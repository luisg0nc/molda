// What every repository that goes public must hold. Run it on a repository's folder:
//
//   node scripts/community/workflows.test.mjs <a checkout of a toolkit's repository>
//
// Under `node --test`, which passes no argument to a file, COMMUNITY_TARGET names the folder. With neither, it checks
// the toolkits that are in this tree. MOLDA's own root is checked on what a push would send, by
// scripts/audit/no-plans.test.mjs.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

/** Folders that are installed, built or private to a checkout, so no part of what is pushed. */
const NOT_PUSHED = new Set([
  '.git', 'node_modules', 'dist', 'out', 'dist-package', '.venv', '__pycache__', '.pytest_cache', '.worktrees', '.superpowers'
])
const EMAIL = /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
/** Domains reserved so that nobody can have them (RFC 2606): a made-up identity in a test is no address. */
const NOBODYS = /[@.](?:invalid|test|example|localhost|example\.(?:com|net|org))$/i
/** A picture at twice the size, such as icon@2x.png, which only looks like an address. */
const PICTURE = /@\d+x\.(?:png|jpe?g|webp|svg)$/i
/** A lock file is the package manager's, and quotes what a dependency's registry entry says, its authors' too. */
const LOCKS = new Set(['pnpm-lock.yaml', 'uv.lock'])

/** Toolkits whose outside program has no build for the Mac that MOLDA's workflows install: they have no macos.yml. */
const LINUX_ONLY = new Set(['tunel'])

const SETTINGS = fileURLToPath(new URL('settings.sh', import.meta.url))
/** A repository's workflow for the Mac. It never blocks a pull request, so its jobs are the ones no check requires. */
const MACOS = 'macos.yml'
const templated = (id) => readFile(new URL(`templates/${id}/.github/workflows/${MACOS}`, import.meta.url), 'utf8')

/** The commands each repository's job for the Mac runs, in this order: the outside programs are the manual's own words. */
const AFTER = (pytest, script) => [
  'pnpm install --frozen-lockfile',
  'pnpm test',
  'uv sync --frozen',
  pytest,
  'export TMPDIR="$RUNNER_TEMP/with a space/tmp"',
  'export UV_PROJECT_ENVIRONMENT="$RUNNER_TEMP/with a space/env"',
  'uv sync --frozen --no-install-project --project engine',
  `node test/${script}`
]
const ON_THE_MAC = {
  // MOLDA's installs what pino and limite need of a person's computer, for its packaged specs.
  molda: [
    'brew install --cask kicad',
    'said="$(kicad-cli version)"',
    'brew install micromamba',
    'micromamba create --yes --prefix "$HOME/.local/share/calculix" --channel conda-forge calculix=2.24',
    'mkdir -p ~/.local/bin',
    'ln -s "$HOME/.local/share/calculix/bin/ccx" ~/.local/bin/ccx'
  ],
  // torno's real build runs twice: keeping every build, and as a person has it, where a runner of 7 GiB has no room
  // for a trial.
  torno: [
    ...AFTER('uv run --no-sync pytest -q', 'real-build.mjs').slice(0, -1),
    'TORNO_KEEP_BUILDS=1 node test/real-build.mjs',
    "uv run --no-sync python - <<'EOF'",
    'export TMPDIR="$RUNNER_TEMP/with a space/tmp"',
    'export UV_PROJECT_ENVIRONMENT="$RUNNER_TEMP/with a space/env"',
    'said="$(node test/real-build.mjs 2>&1)" || code=$?'
  ],
  // pino's real build routes nothing, so a step of its own installs the router and routes a real board.
  pino: [
    'brew install --cask kicad',
    'said="$(kicad-cli version)"',
    ...AFTER('uv run --no-sync pytest -q -m "not kicad_cli and not kicad_libs and not krt and not network"', 'real-build.mjs'),
    'export TMPDIR="$RUNNER_TEMP/with a space/tmp"',
    'export UV_PROJECT_ENVIRONMENT="$RUNNER_TEMP/with a space/env"',
    'uv sync --frozen --no-install-project --project engine',
    'bash test/real-route.sh "$RUNNER_TEMP/with a space/cache"'
  ],
  limite: [
    'brew install micromamba',
    'micromamba create --yes --prefix "$HOME/.local/share/calculix" --channel conda-forge calculix=2.24',
    'mkdir -p ~/.local/bin',
    'ln -s "$HOME/.local/share/calculix/bin/ccx" ~/.local/bin/ccx',
    ...AFTER('uv run --no-sync pytest -q -m "not gmsh and not ccx"', 'real-solve.mjs')
  ]
}

/**
 * A toolkit with no engine: TypeScript alone, so it has no engine's tests, no image of one and nothing to install on a
 * Mac. The repository says so by having no engine/pyproject.toml, which apply.mjs goes by too. MOLDA and the toolkits
 * named above keep their own rules, whatever their folders hold.
 */
function hasNoEngine(root, repo) {
  const named = Object.hasOwn(ON_THE_MAC, repo) || LINUX_ONLY.has(repo)
  return !named && !existsSync(join(root, 'engine', 'pyproject.toml'))
}

function targets() {
  const named = process.argv[2] ?? process.env.COMMUNITY_TARGET
  if (named) return [resolve(named)]
  // A toolkit that `pnpm install` fetched from the lock is no repository of ours to check: it holds no workflow.
  return ['torno', 'pino', 'limite', 'tunel', 'guia']
    .map((id) => fileURLToPath(new URL(`../../toolkits/${id}/`, import.meta.url)))
    .filter((dir) => existsSync(join(dir, '.github')))
}

async function files(root, dir = root) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!NOT_PUSHED.has(entry.name)) found.push(...(await files(root, path)))
    } else if (entry.isFile()) found.push(path)
  }
  return found
}

async function workflows(root) {
  const dir = join(root, '.github', 'workflows')
  const names = (await readdir(dir).catch(() => [])).filter((n) => /\.ya?ml$/.test(n)).sort()
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(join(dir, name), 'utf8') })))
}

/** The lines under a top-level key, without comments and blank lines. */
function block(text, key) {
  const lines = text.split('\n')
  const at = lines.indexOf(`${key}:`)
  if (at < 0) return null
  const under = []
  for (const line of lines.slice(at + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue
    if (!line.startsWith(' ')) break
    under.push(line)
  }
  return under
}

/** Each entry of dependabot.yml's `updates`, as its text. */
function updates(text) {
  return text.split(/^ {2}- (?=package-ecosystem:)/m).slice(1)
}

const field = (entry, name) => new RegExp(`^\\s*${name}: ["']?([^"'\\n]+?)["']?\\s*$`, 'm').exec(entry)?.[1]

/** Each job of a workflow as its lines, by its key. */
function jobBlocks(text) {
  const jobs = new Map()
  let lines
  for (const line of block(text, 'jobs') ?? []) {
    const key = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line)
    if (key) jobs.set(key[1], (lines = []))
    else lines?.push(line)
  }
  return jobs
}

/** A job's own `permissions`, as its lines, or null where it takes the workflow's. */
function jobPermissions(lines) {
  const at = lines.indexOf('    permissions:')
  if (at < 0) return /^ {4}permissions:/m.test(lines.join('\n')) ? ['written on one line'] : null
  const end = lines.findIndex((line, i) => i > at && !line.startsWith('      '))
  return lines.slice(at + 1, end < 0 ? undefined : end).sort()
}

/**
 * The lines of a workflow that a stranger's pull request could turn against the repository: a trigger that runs with a
 * token that can write, or a secret other than GITHUB_TOKEN. A comment line is passed over, but for one with an
 * expression, which GitHub fills in inside a `run:` block too.
 */
function unsafe(text) {
  return text
    .split('\n')
    .filter((line) => !/^\s*#/.test(line) || line.includes('${{'))
    .filter((line) => {
      const rest = line.replace(/\bsecrets(\.GITHUB_TOKEN(?![\w-])|\[\s*'GITHUB_TOKEN'\s*\])/gi, '')
      return /\b(pull_request_target|workflow_run)\b/.test(line) || /\bsecrets\s*[.[):},]/i.test(rest)
    })
    .map((line) => line.trim())
}

/** The lines of a workflow that use an action by anything but its commit, with the version named beside it. */
function loose(text) {
  return text
    .split('\n')
    .filter((line) => /^\s*(- )?uses:/.test(line) && !/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line))
    .map((line) => line.trim())
}

/** The one workflow of a toolkit's repository that may push its engine's image. */
const IMAGE = 'image.yml'

/** The scopes a job of a workflow may write, besides reading: pages.yml publishes, image.yml pushes the image. */
const MAY_WRITE = { 'pages.yml': ['id-token', 'pages'], [IMAGE]: ['packages'] }

/**
 * What a workflow asks of its token beyond reading, as the faults of each. No YAML parser is at hand to scripts/, so
 * `permissions` is read in one form only and anything else is a fault: the key alone on its line, at the top or on a job
 * (never quoted, never a value on the same line, so no `{ ... }` and no `write-all`), and under it a scope, a colon and
 * `read`, `none` or `write`, each on a line of its own and unquoted. Every job holds to read, but pages.yml's job, which
 * may write what MAY_WRITE says of it, and image.yml's, which may push packages, so no other workflow could push an
 * image or, with `actions: write`, start image.yml from a push. image.yml may only start by hand. A comment line asks
 * for nothing.
 */
function packageFaults(found) {
  const faults = []
  for (const { name, text } of found) {
    const lines = text.split('\n')
    const read = new Set()
    let writesPackages = false
    lines.forEach((line, at) => {
      if (/^\s*#/.test(line) || !/permissions/i.test(line)) return
      const key = /^( *)permissions:\s*(#.*)?$/.exec(line)
      if (!key || (key[1].length !== 0 && key[1].length !== 4)) return void faults.push(`${name}: permissions is written in a form this rule does not read: ${line.trim()}`)
      for (let i = at + 1; i < lines.length; i++) {
        if (/^\s*(#.*)?$/.test(lines[i])) continue
        if (lines[i].search(/\S/) <= key[1].length) break
        read.add(i)
        const scope = /^ +([a-z-]+): (read|none|write)\s*(#.*)?$/.exec(lines[i])
        if (!scope) faults.push(`${name}: a scope of permissions is written in a form this rule does not read: ${lines[i].trim()}`)
        else if (scope[2] === 'write') {
          if (key[1].length !== 4 || !MAY_WRITE[name]?.includes(scope[1])) faults.push(`${name}: it may not write ${scope[1]}`)
          else if (scope[1] === 'packages') writesPackages = true
        }
      }
    })
    // A write named anywhere else is no scope of a workflow's token, but never leave one unread.
    lines.forEach((line, at) => {
      if (!read.has(at) && !/^\s*#/.test(line) && /["']?\bwrite(-all)?\b["']?\s*(#.*)?$/.test(line) && /^\s*["']?[\w-]+["']?\s*:/.test(line))
        faults.push(`${name}: a write outside permissions: ${line.trim()}`)
    })
    if (writesPackages && JSON.stringify(block(text, 'on')) !== JSON.stringify(['  workflow_dispatch:'])) faults.push(`${name}: it may only start by hand`)
  }
  return faults
}

/** What a toolkit with no engine has no use for: the two workflows of one, and a step that sets up or runs one. */
function engineFaults(found) {
  return found.flatMap(({ name, text }) => {
    if (name === IMAGE || name === MACOS) return [`${name}: there is no engine to run it for`]
    const steps = [...commands(text), ...(text.match(/^\s*(?:- )?uses: .+$/gm) ?? [])]
    return steps.filter((line) => /(^|[\s/;&|(-])(uv|pytest)\b/.test(line)).map((line) => `${name}: there is no engine: ${line.trim()}`)
  })
}

/** What settings.sh asks of a repository's protected branches, read from what its dry run would send. */
function protection(repo) {
  const run = spawnSync('bash', [SETTINGS, `owner/${repo}`, 'after'], { encoding: 'utf8', env: { ...process.env, GH: 'echo' } })
  assert.equal(run.status, 0, run.stderr)
  const sent = [...run.stdout.matchAll(/^ {2}body: (.+)$/gm)].map((m) => JSON.parse(m[1]))
  const ruleset = sent.find((body) => body.target === 'branch')
  assert.ok(ruleset, 'settings.sh sends no ruleset for a branch')
  const required = ruleset.rules.find((rule) => rule.type === 'required_status_checks')
  return {
    branches: ruleset.conditions.ref_name.include.map((ref) => ref.replace(/^refs\/heads\//, '')),
    contexts: required.parameters.required_status_checks.map((check) => check.context)
  }
}

/**
 * The check names that a pull request into each of `branches` reports, one for each job of a workflow it starts, and
 * why one of them might not be reported by that name. A required check that is never reported blocks every merge. A job
 * skipped by its `if:` reports success, so an `if:` is no fault.
 */
function onPullRequests(found, branches) {
  const names = []
  const faults = []
  for (const { name: file, text } of found) {
    const on = block(text, 'on') ?? []
    const at = on.indexOf('  pull_request:')
    if (at < 0) continue
    const end = on.findIndex((line, i) => i > at && !line.startsWith('    '))
    // A filter on paths or types leaves a pull request with no run at all, and its required checks waiting.
    const filters = on.slice(at + 1, end < 0 ? undefined : end)
    if (filters.length > 0) {
      const listed = filters.length === 1 ? /^ {4}branches: \[(.*)\]$/.exec(filters[0])?.[1] : undefined
      const into = listed?.split(',').map((branch) => branch.trim())
      if (!into || !branches.every((branch) => into.includes(branch))) {
        faults.push(`${file}: pull_request may not start for every pull request into ${branches.join(' and ')}`)
      }
    }
    for (const [key, lines] of jobBlocks(text)) {
      const named = lines.map((line) => /^ {4}name: (.+?)\s*$/.exec(line)?.[1]).find(Boolean) ?? key
      names.push(named)
      // GitHub adds a matrix's values to the name, names a called workflow's jobs after both, and fills an expression.
      const other = lines.some((line) => /^ {4}(strategy|uses):/.test(line)) || named.includes('${{')
      if (other) faults.push(`${file}: ${key} reports another name than ${named}`)
    }
  }
  return { names, faults }
}

test('a required check that would never report by its name is found', () => {
  const ci = (on, job) => [{ name: 'ci.yml', text: `on:\n${on}\njobs:\n  checks:\n${job}\n    runs-on: x\n` }]
  const plain = '    name: Unit'
  const into = (on, job = plain) => onPullRequests(ci(on, job), ['main', 'dev'])
  for (const on of [
    '  pull_request:\n    branches: [dev, main]',
    '  pull_request:\n    branches: [main, dev]\n  workflow_dispatch:',
    '  pull_request:\n  push:\n    branches: [main]'
  ]) {
    assert.deepEqual(into(on), { names: ['Unit'], faults: [] }, on)
  }
  // A job skipped by its `if:` reports success, so it blocks nothing.
  assert.deepEqual(into('  pull_request:', `${plain}\n    if: github.base_ref == 'main'`).faults, [])
  const both = '  pull_request:\n    branches: [dev, main]'
  for (const [on, job] of [
    ['  pull_request:\n    branches: [main]', plain],
    ['  pull_request:\n    branches:\n      - main\n      - dev', plain],
    ['  pull_request:\n    paths: [src/**]', plain],
    ['  pull_request:\n    branches: [dev, main]\n    paths-ignore: [docs/**]', plain],
    ['  pull_request:\n    types: [closed]', plain],
    [both, `${plain}\n    strategy:\n      matrix:\n        node: [22]`],
    [both, `${plain}\n    uses: ./.github/workflows/other.yml`],
    [both, '    name: Unit on ${{ runner.os }}']
  ]) {
    assert.equal(into(on, job).faults.length, 1, `${on}\n${job}`)
  }
})

/** The script of each `run:` of a workflow, in order. */
function scripts(text) {
  const lines = text.split('\n')
  const found = []
  for (const [at, line] of lines.entries()) {
    const run = /^( *(?:- )?)run: (.+?)\s*$/.exec(line)
    if (!run) continue
    if (run[2] !== '|') {
      found.push(run[2])
      continue
    }
    const under = []
    for (const next of lines.slice(at + 1)) {
      if (next.trim() !== '' && next.search(/\S/) <= run[1].length) break
      under.push(next.trim())
    }
    found.push(under.join('\n').trim())
  }
  return found
}

const commands = (text) => scripts(text).flatMap((script) => script.split('\n'))

/** Runs one step's script as the runner does, with `program` standing at `path` under a made-up home, saying `says`. */
async function runStep(script, path, says, code) {
  const home = await mkdtemp(join(tmpdir(), 'molda-step-'))
  try {
    const program = join(home, path)
    await mkdir(join(program, '..'), { recursive: true })
    await writeFile(program, `#!/bin/sh\necho '${says}'\nexit ${code}\n`)
    await chmod(program, 0o755)
    return spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { HOME: home, PATH: `${join(program, '..')}:/usr/bin:/bin` } })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

/** What a repository's workflow for the Mac must hold, MOLDA's and a toolkit's. */
function macRules(repo, read) {
  // `macos-latest` moves by itself, and `-large`, `-xlarge` and `-intel` are Intel or paid for.
  test('macos.yml names its runner by version', async () => {
    const runners = (await read()).match(/^ +runs-on: .+$/gm)?.map((line) => line.trim())
    assert.ok(runners, 'it names no runner')
    for (const runner of runners) assert.match(runner, /^runs-on: macos-\d+$/)
  })

  // The Mac runners' queue can be long: a run that waited is not thrown away for a newer one.
  test('macos.yml has no cancel-in-progress', async () => {
    const text = await read()
    assert.deepEqual(block(text, 'concurrency'), ['  group: macos-${{ github.ref }}', '  cancel-in-progress: false'])
    assert.equal(text.match(/^\s*cancel-in-progress:/gm).length, 1)
  })

  test('macos.yml is not among the required checks of repos.json', async () => {
    const { names } = onPullRequests([{ name: MACOS, text: await read() }], ['main'])
    assert.deepEqual(names, repo === 'molda' ? ['macOS', 'macOS e2e'] : ['macOS'])
    const { contexts } = protection(repo)
    assert.deepEqual(names.filter((name) => contexts.includes(name)), [])
  })

  if (repo === 'molda') {
    const job = async (key) => {
      const lines = jobBlocks(await read()).get(key)
      assert.ok(lines, `${MACOS} has no job ${key}`)
      return lines.join('\n')
    }
    const steps = (text) => text.split(/^ {6}- /m).slice(1)
    const runs = (text) => [...text.matchAll(/^ +(?:- )?run: (.+)$/gm)].map((m) => m[1])
    const GATE = /^(?: {8})?if: steps\.lock\.outputs\.empty != 'true'$/m

    test('macos.yml starts by hand, for a pull request into main and each week', async () => {
      const on = block(await read(), 'on') ?? []
      const byHand = ['  workflow_dispatch:', '    inputs:', '      outside_programs:']
      assert.deepEqual(on.slice(0, 3), byHand, on.join('\n'))
      assert.match(on[3], /^ {8}description: \S/)
      assert.deepEqual(on.slice(4, 9), ['        type: boolean', '        default: true', '  pull_request:', '    branches: [main]', '  schedule:'])
      assert.equal(on.length, 10, on.join('\n'))
      assert.match(on[9], /^ {4}- cron: '\d{1,2} \d{1,2} \* \* [0-6]'$/)
    })

    test('macos.yml installs from the lock, typechecks, tests, packages and reads the package', async () => {
      assert.deepEqual(runs(await job('macos')), [
        'node scripts/package-gate.mjs',
        'pnpm install --frozen-lockfile',
        'pnpm typecheck',
        'pnpm test',
        'pnpm package',
        'brew install --cask kicad',
        '|',
        'brew install micromamba',
        'micromamba create --yes --prefix "$HOME/.local/share/calculix" --channel conda-forge calculix=2.24',
        '|',
        '|',
        'pnpm -C host test:package',
        'shasum -a 256 MOLDA-*.dmg MOLDA-*.zip > SHA256SUMS-macos && cat SHA256SUMS-macos'
      ])
    })

    // What the packaged specs need of a person's computer, there before they run, in the manual's own words.
    test('macos.yml installs the outside programs as the manual says before the package is read', async () => {
      const run = commands(await job('macos'))
      let from = run.indexOf('pnpm package')
      for (const command of [...ON_THE_MAC.molda, 'pnpm -C host test:package']) {
        const at = run.indexOf(command, from)
        assert.ok(at >= 0, `it does not run, in its place: ${command}`)
        from = at + 1
      }
    })

    // Only a run asked for by hand can leave them out: on a pull request and each week they are installed. The specs
    // are told by the same word (scripts/outside-programs.mjs).
    test('macos.yml leaves the outside programs out only where a run by hand asks for that', async () => {
      const text = await job('macos')
      assert.match(text, /^ {4}env:\n(?: {6}#.*\n)* {6}MOLDA_OUTSIDE_PROGRAMS: \$\{\{ github\.event_name == 'workflow_dispatch' && !inputs\.outside_programs && 'off' \|\| 'on' \}\}$/m)
      const INSTALLED = /^(?: {8})?if: steps\.lock\.outputs\.empty != 'true' && env\.MOLDA_OUTSIDE_PROGRAMS != 'off'$/m
      const these = steps(text).filter((step) => INSTALLED.test(step)).flatMap((step) => commands(`      - ${step}`))
      for (const command of ON_THE_MAC.molda) assert.ok(these.includes(command), `not under the switch: ${command}`)
      const others = steps(text).filter((step) => !INSTALLED.test(step)).flatMap((step) => commands(`      - ${step}`))
      assert.deepEqual(others.filter((line) => /kicad|micromamba|ccx/.test(line)), [])
    })

    // The typecheck and the unit tests need no package, so an empty lock leaves them running.
    test("macos.yml's package steps, and they alone, stand aside where the lock is empty", async () => {
      const all = steps(await job('macos'))
      const gate = all.findIndex((step) => step.startsWith('id: lock\n'))
      assert.ok(gate >= 0, 'no step reads the lock')
      const gated = all.filter((step) => GATE.test(step)).map((step) => runs(`      - ${step}`)[0] ?? /uses: ([\w./-]+)@/.exec(step)[1])
      assert.deepEqual(gated, ['pnpm package', 'pnpm -C host test:package', 'shasum -a 256 MOLDA-*.dmg MOLDA-*.zip > SHA256SUMS-macos && cat SHA256SUMS-macos', 'actions/upload-artifact'])
      assert.ok(all.findIndex((step) => GATE.test(step)) > gate)
    })

    // electron-builder signs nothing in a pull request's run unless told to, and the app must be signed to be checked.
    test("macos.yml has the app signed in a pull request's run too", async () => {
      const packaging = steps(await job('macos')).find((step) => /^run: pnpm package$/m.test(step))
      assert.match(packaging, /^ {8}env:\n(?: {10}#.*\n)* {10}CSC_FOR_PULL_REQUEST: 'true'$/m)
    })

    test('macos.yml keeps the dmg, the zip and their sums as one artefact', async () => {
      const upload = steps(await job('macos')).find((step) => /name: molda-macos$/m.test(step))
      assert.ok(upload, 'no artefact molda-macos')
      assert.match(upload, /path: \|\n {12}host\/dist-package\/MOLDA-\*\.dmg\n {12}host\/dist-package\/MOLDA-\*\.zip\n {12}host\/dist-package\/SHA256SUMS-macos\n {10}if-no-files-found: error/)
    })

    test('macos.yml runs the whole e2e suite in a job of its own', async () => {
      assert.deepEqual(runs(await job('e2e')), ['pnpm install --frozen-lockfile', 'pnpm -C host exec install-electron', 'pnpm test:e2e'])
    })
    kicadRule(read)
    ccxRule(read)
    return
  }

  test('macos.yml starts by hand and for a pull request into main, and never by itself', async () => {
    assert.deepEqual(block(await read(), 'on'), ['  workflow_dispatch:', '  pull_request:', '    branches: [main]'])
  })

  test("macos.yml runs where MOLDA's does, and is stopped after a time of its own", async () => {
    const text = await read()
    // MOLDA's has more than one job: every job of either runs on the one image.
    const runner = (of) => [...new Set(of.match(/^ +runs-on: .+$/gm))]
    assert.deepEqual(runner(text), runner(await templated('molda')))
    assert.match(text, /^ {4}timeout-minutes: \d+$/m)
  })

  test('macos.yml installs the outside programs as the manual says, tests, and runs the real script', async () => {
    const run = commands(await read())
    let from = 0
    for (const command of ON_THE_MAC[repo]) {
      const at = run.indexOf(command, from)
      assert.ok(at >= 0, `it does not run, in its place: ${command}`)
      from = at + 1
    }
    if (repo !== 'pino') assert.ok(!run.some((line) => line.includes('kicad')), 'only pino installs KiCad')
    if (repo !== 'limite') assert.ok(!run.some((line) => line.includes('micromamba')), 'only limite installs CalculiX')
  })

  if (repo === 'torno') {
    test("macos.yml prints Mach's page counts beside what the engine reads of them", async () => {
      const step = scripts(await read()).find((script) => script.includes('machmem'))
      assert.ok(step, 'no step asks of the memory')
      for (const asked of ['free_count', 'inactive_count', 'speculative_count', 'purgeable_count', 'host_page_size', 'machmem.available()']) {
        assert.ok(step.includes(asked), asked)
      }
    })

    test("macos.yml passes the run with no switch only on the first trial's own refusal for memory", async () => {
      const step = scripts(await read()).find((script) => script.includes('|| code=$?'))
      assert.ok(step, 'no step runs the real build for its refusal')
      assert.ok(!step.includes('TORNO_KEEP_BUILDS'), 'it runs as a person has it')
      const refused = 'AssertionError [ERR_ASSERTION]: there is not memory to build /t/with a space/sized a second time for a trial without letting a built project go; try again'
      const tried = 'trial: 600 mm3 tried, 5400 mm3 still held'
      const room = /The runner had room/
      const other = /not with the first trial.s refusal/
      for (const [says, code, fails] of [
        [`params: {}\n${refused}`, 1, null],
        [`${tried}\nPASS`, 0, room],
        ['PASS', 0, room],
        // The first trial ran, and a later one was refused or something else failed.
        [`${tried}\n${refused}`, 1, room],
        ['AssertionError [ERR_ASSERTION]: build: error', 1, other],
        ['build: there is not memory to build /t/sized a second time for a trial without letting a built project go', 1, other],
        [refused, 134, other]
      ]) {
        // `uv` stands as a function and the runner's folder is the made-up home; `node` says the words.
        const done = await runStep(`RUNNER_TEMP="$HOME"\nuv() { :; }\n${step}`, 'bin/node', says.replaceAll('\n', "'; echo '"), code)
        const said = `${done.stdout}${done.stderr}`
        assert.equal(done.status === 0, fails === null, `${says} (${code}): ${said}`)
        if (fails) assert.match(said, fails)
        assert.ok(done.stdout.includes(says.split('\n')[0]), 'what the script says is printed')
      }
    })
  }

  if (repo === 'pino') kicadRule(read)
  if (repo === 'limite') ccxRule(read)
}

/** The step that asks the installed KiCad its version, as it runs. */
function kicadRule(read) {
  test('macos.yml fails with a KiCad that is not 10', async () => {
    const check = scripts(await read()).find((script) => script.includes('kicad-cli version'))
    assert.ok(check, 'no step asks kicad-cli its version')
    for (const [says, passes] of [['10.0.8', true], ['9.0.5', false], ['110.0', false]]) {
      const done = await runStep(check, 'bin/kicad-cli', says, 0)
      assert.equal(done.status === 0, passes, `${says}: ${done.stdout}${done.stderr}`)
      assert.ok(done.stdout.includes(says), 'the version is printed')
    }
  })
}

/** The step that starts the linked ccx, as it runs. `ccx -v` exits 201, so its words are what tell. */
function ccxRule(read) {
  test('macos.yml fails where the linked ccx does not start or is not 2.24', async () => {
    const check = scripts(await read()).find((script) => script.includes('.local/bin/ccx" -v'))
    assert.ok(check, 'no step starts the linked ccx')
    for (const [says, code, passes] of [
      ['This is Version 2.24', 201, true],
      ['This is Version 2.23', 201, false],
      ['dyld: Library not loaded', 134, false]
    ]) {
      const done = await runStep(check, '.local/bin/ccx', says, code)
      assert.equal(done.status === 0, passes, `${says}: ${done.stdout}${done.stderr}`)
      assert.ok(done.stdout.includes(says), 'what ccx says is printed')
    }
  })
}

const PAGES = () => readFile(new URL('templates/pages/.github/workflows/pages.yml', import.meta.url), 'utf8')
const REPOS = async () => JSON.parse(await readFile(new URL('repos.json', import.meta.url), 'utf8'))

/** What a workflow that publishes site/ to GitHub Pages must be. */
function pagesRules(text) {
  assert.deepEqual(block(text, 'on'), ['  push:', '    branches: [main]'])
  // No install and no build: nothing runs but the actions.
  assert.doesNotMatch(text, /^\s*(- )?run:/m)
  const actions = [...text.matchAll(/^\s*(?:- )?uses: ([\w./-]+)@/gm)].map((m) => m[1])
  assert.deepEqual(actions, ['actions/checkout', 'actions/upload-pages-artifact', 'actions/deploy-pages'])
  assert.deepEqual(text.match(/^ +path: .+$/gm)?.map((line) => line.trim()), ['path: site'])
  // Left to itself the upload drops every file whose name starts with a dot.
  assert.match(text, /^ +include-hidden-files: true$/m)

  // The job that holds the repository's files may only read; the one that may publish checks nothing out.
  const jobs = [...jobBlocks(text).values()]
  const publishing = jobs.filter((lines) => lines.some((line) => line.includes('actions/deploy-pages@')))
  assert.equal(publishing.length, 1)
  assert.deepEqual(jobPermissions(publishing[0]), ['      id-token: write', '      pages: write'])
  assert.ok(!publishing[0].some((line) => line.includes('actions/checkout@')), 'the publishing job checks out')
  assert.ok(publishing[0].includes('      name: github-pages'), 'it names no github-pages environment')
  for (const lines of jobs) if (lines !== publishing[0]) assert.equal(jobPermissions(lines), null)
}

describe('templates/pages', () => {
  test('pages.yml publishes site/ as it is, and may only read, names no secret and pins every action', async () => {
    const text = await PAGES()
    pagesRules(text)
    assert.deepEqual(block(text, 'permissions'), ['  contents: read'])
    assert.deepEqual(unsafe(text), [])
    assert.deepEqual(loose(text), [])
  })

  test("repos.json names each toolkit's site at a name of its own, and MOLDA's none", async () => {
    const repos = await REPOS()
    for (const id of ['torno', 'pino', 'limite', 'tunel', 'guia']) assert.equal(repos[id].pages, `https://${id}.luisg.me`, id)
    assert.equal(repos.molda.pages, undefined)
  })
})

// The templates themselves, which this tree holds whether or not a toolkit's repository is at hand.
for (const id of Object.keys(ON_THE_MAC)) {
  describe(`templates/${id}`, () => {
    const read = () => templated(id)
    test('macos.yml may only read, names no secret and pins every action', async () => {
      const text = await read()
      assert.deepEqual(block(text, 'permissions'), ['  contents: read'])
      assert.deepEqual(unsafe(text), [])
      assert.deepEqual(loose(text), [])
    })
    macRules(id, read)
  })
}

const here = targets()
// Without a word, a tree with no toolkit of its own would pass with nothing looked at.
if (here.length === 0) test('no toolkit in this tree has a repository to check', { skip: true }, () => {})

test('what a fork could turn against the repository is found, however it is written', () => {
  for (const text of [
    'on: pull_request_target',
    'on: [push, pull_request_target]',
    'on:\n  workflow_run:\n    workflows: [CI]',
    'env:\n  A: ${{ secrets.NPM_TOKEN }}',
    "env:\n  A: ${{ secrets['NPM_TOKEN'] }}",
    'env:\n  A: ${{ SECRETS.NPM_TOKEN }}',
    'env:\n  A: ${{ toJSON(secrets) }}',
    'env:\n  A: ${{ secrets.GITHUB_TOKEN_OF_ANOTHER }}',
    '    secrets: inherit',
    'run: |\n  # ${{ secrets.NPM_TOKEN }}'
  ]) {
    assert.equal(unsafe(text).length, 1, text)
  }
  for (const text of [
    '# Never pull_request_target, and no secrets.NAME.',
    'on:\n  pull_request:\n  workflow_dispatch:',
    '# No job needs a secret.',
    'env:\n  A: ${{ secrets.GITHUB_TOKEN }}',
    "env:\n  A: ${{ secrets['GITHUB_TOKEN'] }}"
  ]) {
    assert.deepEqual(unsafe(text), [], text)
  }
})

test('a workflow that may write packages is found unless it is image.yml, run by hand alone', () => {
  const image = (on, perms = '      packages: write') =>
    `on:\n${on}\npermissions:\n  contents: read\njobs:\n  image:\n    permissions:\n      contents: read\n${perms}\n`
  assert.deepEqual(packageFaults([{ name: 'image.yml', text: image('  workflow_dispatch:') }]), [])
  assert.deepEqual(packageFaults([{ name: 'ci.yml', text: 'on:\n  pull_request:\npermissions:\n  contents: read\n' }]), [])
  // A comment that names the permission asks for nothing.
  assert.deepEqual(packageFaults([{ name: 'ci.yml', text: '# image.yml alone has packages: write\non:\n  pull_request:\n' }]), [])
  for (const [name, text] of [
    ['ci.yml', image('  workflow_dispatch:')],
    ['image.yml', image('  workflow_dispatch:\n  push:\n    branches: [main]')],
    ['image.yml', image('  pull_request:')],
    ['image.yml', image('  workflow_dispatch:', '    permissions: write-all')],
    ['ci.yml', 'on:\n  pull_request:\npermissions: write-all\n']
  ]) {
    assert.ok(packageFaults([{ name, text }]).length > 0, `${name}\n${text}`)
  }
})

test('a write of any kind is found however permissions are written, but for the two jobs that need one', () => {
  const job = (perms, on = '  pull_request:') => `on:\n${on}\npermissions:\n  contents: read\njobs:\n  one:\n${perms}\n`
  const flow = (perms) => `on:\n  workflow_dispatch:\npermissions:\n  contents: read\njobs:\n  one:\n    permissions: ${perms}\n`
  const ok = [
    ['ci.yml', job('    permissions:\n      contents: read\n      pull-requests: read')],
    ['ci.yml', job('    permissions:\n      contents: read # to check out\n      actions: none')],
    ['pages.yml', job('    permissions:\n      pages: write\n      id-token: write\n      contents: read')],
    ['image.yml', job('    permissions:\n      contents: read\n      packages: write', '  workflow_dispatch:')]
  ]
  for (const [name, text] of ok) assert.deepEqual(packageFaults([{ name, text }]), [], `${name}\n${text}`)
  const bad = [
    // Flow form, at the top or on a job.
    ['image.yml', flow('{ contents: read, packages: write }')],
    ['ci.yml', flow('{ contents: read, packages: write }')],
    ['ci.yml', 'on:\n  pull_request:\npermissions: { contents: read, packages: write }\n'],
    ['ci.yml', 'on:\n  pull_request:\njobs:\n  one: { permissions: { packages: write } }\n'],
    ['ci.yml', 'on:\n  pull_request:\npermissions:\n  { contents: read, packages: write }\n'],
    // Quoted forms.
    ['image.yml', job('    permissions:\n      contents: read\n      packages: "write"', '  workflow_dispatch:')],
    ['image.yml', job('    permissions:\n      contents: read\n      "packages": write', '  workflow_dispatch:')],
    ['ci.yml', job("    permissions:\n      packages: 'write'")],
    ['ci.yml', job('    "permissions":\n      packages: write')],
    // write-all, quoted or not, anywhere.
    ['ci.yml', flow('write-all')],
    ['ci.yml', flow('"write-all"')],
    ['ci.yml', flow("'write-all'")],
    ['image.yml', flow('write-all')],
    ['ci.yml', 'on:\n  pull_request:\npermissions: "write-all"\n'],
    // A job outside pages.yml and image.yml holds to read.
    ['ci.yml', job('    permissions:\n      contents: write')],
    ['ci.yml', job('    permissions:\n      pull-requests: write')],
    ['ci.yml', job('    permissions:\n      id-token: write')],
    ['ci.yml', job('    permissions:\n      pages: write')],
    ['macos.yml', job('    permissions:\n      contents: read\n      issues: write')],
    // Nor does pages.yml or image.yml hold more than its own scopes.
    ['pages.yml', job('    permissions:\n      contents: write')],
    ['pages.yml', job('    permissions:\n      packages: write')],
    ['image.yml', job('    permissions:\n      contents: write\n      packages: write', '  workflow_dispatch:')],
    ['image.yml', job('    permissions:\n      id-token: write', '  workflow_dispatch:')],
    // actions: write could start image.yml from a workflow a push starts.
    ['ci.yml', job('    permissions:\n      actions: write')],
    ['image.yml', job('    permissions:\n      packages: write\n      actions: write', '  workflow_dispatch:')],
    ['ci.yml', 'on:\n  push:\npermissions:\n  contents: read\n  actions: write\n'],
    // A write named at the top is no job's.
    ['image.yml', 'on:\n  workflow_dispatch:\npermissions:\n  packages: write\n']
  ]
  for (const [name, text] of bad) assert.ok(packageFaults([{ name, text }]).length > 0, `${name}\n${text}`)
})

test('a toolkit with no engine is one with no engine/pyproject.toml, and none of those named', async () => {
  const root = await mkdtemp(join(tmpdir(), 'molda-engine-'))
  try {
    assert.equal(hasNoEngine(root, 'guia'), true)
    for (const named of ['molda', 'torno', 'pino', 'limite', 'tunel']) assert.equal(hasNoEngine(root, named), false, named)
    await mkdir(join(root, 'engine'))
    await writeFile(join(root, 'engine', 'pyproject.toml'), '')
    assert.equal(hasNoEngine(root, 'guia'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('what only an engine would need is found in a toolkit that has none', () => {
  const job = (steps) => `on:\n  pull_request:\njobs:\n  one:\n    steps:\n${steps}\n`
  assert.deepEqual(engineFaults([{ name: 'ci.yml', text: job('      # no uv and no pytest\n      - run: pnpm test') }]), [])
  for (const [name, text] of [
    ['image.yml', job('      - run: pnpm test')],
    ['macos.yml', job('      - run: pnpm test')],
    ['ci.yml', job('      - run: uv sync --frozen')],
    ['ci.yml', job('      - run: |\n          cd engine\n          pytest -q')],
    ['ci.yml', job('      - uses: astral-sh/setup-uv@0000000000000000000000000000000000000000 # v1.0.0')]
  ]) {
    assert.equal(engineFaults([{ name, text }]).length, 1, `${name}\n${text}`)
  }
})

for (const root of here) {
  const label = relative(process.cwd(), root) || '.'
  const packageName = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).name
  const repo = packageName.replace(/^molda-toolkit-/, '')

  describe(label, () => {
    test('every workflow has top-level permissions contents read', async () => {
      const found = await workflows(root)
      assert.ok(found.length > 0, 'there is no workflow')
      for (const { name, text } of found) {
        assert.deepEqual(block(text, 'permissions'), ['  contents: read'], name)
      }
    })

    // Both triggers run with a token that can write, whoever opened the pull request, and no job needs a secret.
    test('no workflow uses pull_request_target or workflow_run, or names a secret but GITHUB_TOKEN', async () => {
      const found = await workflows(root)
      assert.ok(found.length > 0, 'there is no workflow')
      assert.deepEqual(found.flatMap(({ name, text }) => unsafe(text).map((line) => `${name}: ${line}`)), [])
    })

    test('only image.yml may push an image, it starts by hand alone, and no other job writes', async () => {
      assert.deepEqual(packageFaults(await workflows(root)), [])
    })

    test('every uses is pinned to a 40-hex SHA', async () => {
      const found = await workflows(root)
      assert.ok(found.length > 0, 'there is no workflow')
      assert.deepEqual(found.flatMap(({ name, text }) => loose(text).map((line) => `${name}: ${line}`)), [])
    })

    test('dependency review runs on pull requests', async () => {
      const review = (await workflows(root)).find((w) => w.name === 'dependency-review.yml')
      assert.ok(review, 'there is no dependency-review.yml')
      assert.match(review.text, /^ {2}pull_request:$/m)
      assert.match(review.text, /uses: actions\/dependency-review-action@/)
    })

    test('dependabot.yml names npm, github-actions and, where there is an engine, uv at /engine', async () => {
      const text = await readFile(join(root, '.github', 'dependabot.yml'), 'utf8')
      assert.match(text, /^version: 2$/m)
      const entries = updates(text)
      const named = entries.map((e) => `${field(e, '- package-ecosystem') ?? field(e, 'package-ecosystem')} ${field(e, 'directory')}`)
      const expected = ['npm /', 'github-actions /']
      if (existsSync(join(root, 'engine', 'pyproject.toml'))) expected.push('uv /engine')
      assert.deepEqual(named.sort(), expected.sort())
      for (const entry of entries) {
        assert.equal(field(entry, 'interval'), 'weekly')
        assert.equal(field(entry, 'open-pull-requests-limit'), '5')
        assert.match(entry, /patterns: \["\*"\]\n\s+update-types: \[minor, patch\]/)
      }
    })

    test("every version update goes into dev, and CONTRIBUTING.md says so", async () => {
      const entries = updates(await readFile(join(root, '.github', 'dependabot.yml'), 'utf8'))
      assert.ok(entries.length > 0, 'there is no update entry')
      for (const entry of entries) assert.equal(field(entry, 'target-branch'), 'dev', entry.split('\n')[0])
      const contributing = (await readFile(join(root, 'CONTRIBUTING.md'), 'utf8')).replace(/\s+/g, ' ')
      assert.match(contributing, /Dependabot's version updates go into `dev` too\./)
      assert.match(contributing, /security updates go to the default branch/)
    })

    test('three and @types/three are ignored', async () => {
      const text = await readFile(join(root, '.github', 'dependabot.yml'), 'utf8')
      const npm = updates(text).find((e) => e.startsWith('package-ecosystem: npm\n'))
      assert.ok(npm, 'there is no npm entry')
      const ignored = npm.slice(npm.indexOf('    ignore:\n'))
      assert.match(ignored, /^ {6}- dependency-name: three$/m)
      assert.match(ignored, /^ {6}- dependency-name: "@types\/three"$/m)
      const electron = /- dependency-name: electron\n\s+update-types: \["version-update:semver-major"\]/
      if (repo === 'molda') assert.match(ignored, electron)
      else assert.doesNotMatch(ignored, /dependency-name: electron/)
      // A toolkit's SDK is a file on a release, named by its address: a newer one is taken by hand.
      if (repo !== 'molda') assert.match(ignored, /^ {6}- dependency-name: "@molda\/sdk"$/m)
    })

    test('the community files are there', () => {
      const wanted = [
        'SECURITY.md',
        'CONTRIBUTING.md',
        'CODE_OF_CONDUCT.md',
        '.github/ISSUE_TEMPLATE/bug.yml',
        '.github/ISSUE_TEMPLATE/idea.yml',
        '.github/ISSUE_TEMPLATE/config.yml',
        '.github/pull_request_template.md'
      ]
      assert.deepEqual(wanted.filter((path) => !existsSync(join(root, path))), [])
    })

    // Only what runs on a pull request can be required of one: a check that never reports would block every merge.
    test("the settings script's required checks are the jobs that run on a pull request, by their names", async () => {
      const { branches, contexts } = protection(repo)
      const found = (await workflows(root)).filter((w) => w.name !== MACOS)
      const { names, faults } = onPullRequests(found, branches)
      assert.deepEqual(faults, [])
      assert.deepEqual(contexts.sort(), names.sort())
    })

    const noEngine = hasNoEngine(root, repo)

    if (LINUX_ONLY.has(repo)) {
      test('there is no macos.yml, since it runs OpenFOAM, which is Linux only here', async () => {
        assert.equal((await workflows(root)).find((w) => w.name === MACOS), undefined)
      })
    } else if (noEngine) {
      test('a toolkit with no engine has no image.yml, no macos.yml and no step for an engine', async () => {
        assert.deepEqual(engineFaults(await workflows(root)), [])
      })
    } else {
      macRules(repo, async () => {
        const found = (await workflows(root)).find((w) => w.name === MACOS)
        assert.ok(found, `there is no ${MACOS}`)
        return found.text
      })
    }

    if (repo !== 'molda' && !LINUX_ONLY.has(repo) && !noEngine) {
      test("macos.yml runs the engine's tests as ci.yml does", async () => {
        const found = await workflows(root)
        const of = (name) => commands(found.find((w) => w.name === name)?.text ?? '').filter((line) => line.includes('pytest'))
        assert.ok(of('ci.yml').length > 0, 'ci.yml runs no pytest')
        assert.deepEqual(of(MACOS), of('ci.yml'))
      })
    }

    // A push starts no CI run, and a release waits for one on the commit it tags.
    test('CI can be run by hand', async () => {
      const ci = (await workflows(root)).find((w) => w.name === 'ci.yml')
      assert.ok(ci, 'there is no ci.yml')
      assert.ok(block(ci.text, 'on')?.includes('  workflow_dispatch:'), 'on: has no workflow_dispatch')
    })

    test('a site/ folder is published to GitHub Pages as it is, and only a site/ folder', async () => {
      const pages = (await workflows(root)).find((w) => w.name === 'pages.yml')
      if (!existsSync(join(root, 'site', 'index.html'))) {
        assert.equal(pages, undefined, 'pages.yml publishes a site/ that is not there')
        return
      }
      assert.ok(pages, 'there is a site/ and no pages.yml')
      pagesRules(pages.text)
      // The same workflow as every other toolkit's, which apply.mjs writes, at the address repos.json names.
      assert.equal(pages.text, await PAGES(), 'pages.yml is not as templates/pages/ has it')
      const address = (await REPOS())[repo]?.pages
      assert.ok(address, `repos.json names no "pages" address for ${repo}`)
      const cname = join(root, 'site', 'CNAME')
      if (existsSync(cname)) assert.equal((await readFile(cname, 'utf8')).trim(), new URL(address).host, 'site/CNAME')
    })

    test('no file names an email address', async () => {
      const naming = []
      for (const path of await files(root)) {
        if (LOCKS.has(basename(path))) continue
        const bytes = await readFile(path)
        if (bytes.includes(0)) continue
        for (const [address] of bytes.toString('utf8').matchAll(EMAIL)) {
          if (!NOBODYS.test(address) && !PICTURE.test(address)) naming.push(`${relative(root, path)}: ${address}`)
        }
      }
      assert.deepEqual(naming, [])
    })
  })
}
