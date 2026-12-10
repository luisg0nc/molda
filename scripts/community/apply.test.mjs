import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const APPLY = fileURLToPath(new URL('apply.mjs', import.meta.url))
const made = []
after(() => Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true }))))

async function repo(packageName, { engine = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'molda-community-'))
  made.push(dir)
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: packageName }))
  if (engine) {
    await mkdir(join(dir, 'engine'))
    await writeFile(join(dir, 'engine', 'pyproject.toml'), '')
  }
  return dir
}

const apply = (...args) => spawnSync(process.execPath, [APPLY, ...args], { encoding: 'utf8' })

async function tree(root, dir = root) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...(await tree(root, path)))
    else found.push(relative(root, path))
  }
  return found.sort()
}

const WRITTEN = [
  '.github/ISSUE_TEMPLATE/bug.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/idea.yml',
  '.github/dependabot.yml',
  '.github/pull_request_template.md',
  '.github/workflows/dependency-review.yml',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'SECURITY.md'
]

test('writes the files with no placeholder left, and nothing else', async () => {
  const dir = await repo('molda-toolkit-limite', { engine: true })
  const run = apply(dir, 'toolkit')
  assert.equal(run.status, 0, run.stderr)
  const written = [...WRITTEN, '.github/workflows/macos.yml']
  assert.deepEqual(await tree(dir), [...written, 'engine/pyproject.toml', 'package.json'].sort())
  for (const path of written) assert.doesNotMatch(await readFile(join(dir, path), 'utf8'), /\{\{\w+\}\}/, path)
  const security = await readFile(join(dir, 'SECURITY.md'), 'utf8')
  assert.match(security, /github\.com\/luisg0nc\/limite\/security\/advisories\/new/)
  assert.match(await readFile(join(dir, 'CONTRIBUTING.md'), 'utf8'), /https:\/\/molda\.luisg\.me\/limite\//)
})

test('each toolkit gets the workflow for the Mac of its own, from the folder named after it', async () => {
  for (const [id, script] of [['torno', 'real-build'], ['pino', 'real-build'], ['limite', 'real-solve']]) {
    const dir = await repo(`molda-toolkit-${id}`)
    assert.equal(apply(dir, 'toolkit').status, 0)
    const workflow = await readFile(join(dir, '.github/workflows/macos.yml'), 'utf8')
    assert.equal(workflow, await readFile(new URL(`templates/${id}/.github/workflows/macos.yml`, import.meta.url), 'utf8'))
    assert.ok(workflow.includes(`node test/${script}.mjs`), id)
  }
})

// tunel runs OpenFOAM, which MOLDA's workflows do not install for the Mac: it gets the common files and no macos.yml.
test('tunel gets the common files and no workflow for the Mac', async () => {
  const dir = await repo('molda-toolkit-tunel', { engine: true })
  const run = apply(dir, 'toolkit')
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(await tree(dir), [...WRITTEN, 'engine/pyproject.toml', 'package.json'].sort())
  assert.match(await readFile(join(dir, 'CONTRIBUTING.md'), 'utf8'), /https:\/\/molda\.luisg\.me\/tunel\//)
})

// A page in site/ is published by the workflow every toolkit's site has, and only where there is one.
test('a toolkit with a page in site/ gets the workflow that publishes it, and one without none', async () => {
  for (const id of ['torno', 'pino', 'limite', 'tunel']) {
    const dir = await repo(`molda-toolkit-${id}`, { engine: true })
    await mkdir(join(dir, 'site'))
    await writeFile(join(dir, 'site', 'index.html'), '<!DOCTYPE html>')
    const run = apply(dir, 'toolkit')
    assert.equal(run.status, 0, run.stderr)
    const workflow = await readFile(join(dir, '.github/workflows/pages.yml'), 'utf8')
    assert.equal(workflow, await readFile(new URL('templates/pages/.github/workflows/pages.yml', import.meta.url), 'utf8'))
  }
  const none = await repo('molda-toolkit-limite', { engine: true })
  assert.equal(apply(none, 'toolkit').status, 0)
  assert.ok(!(await tree(none)).includes('.github/workflows/pages.yml'))
})

test('uv is named only where there is an engine', async () => {
  const dir = await repo('molda-toolkit-torno')
  assert.equal(apply(dir, 'toolkit').status, 0)
  assert.doesNotMatch(await readFile(join(dir, '.github/dependabot.yml'), 'utf8'), /package-ecosystem: uv/)
})

test("a toolkit's SDK, a file on a release, is not Dependabot's to move", async () => {
  const toolkit = await repo('molda-toolkit-torno')
  assert.equal(apply(toolkit, 'toolkit').status, 0)
  assert.match(await readFile(join(toolkit, '.github/dependabot.yml'), 'utf8'), /^ {6}- dependency-name: "@molda\/sdk"$/m)
  const molda = await repo('molda')
  assert.equal(apply(molda, 'molda').status, 0)
  assert.doesNotMatch(await readFile(join(molda, '.github/dependabot.yml'), 'utf8'), /@molda\/sdk/)
})

test('the molda profile ignores electron majors and names no uv', async () => {
  const dir = await repo('molda')
  assert.equal(apply(dir, 'molda').status, 0)
  const dependabot = await readFile(join(dir, '.github/dependabot.yml'), 'utf8')
  assert.match(dependabot, /dependency-name: electron\n\s+update-types: \["version-update:semver-major"\]/)
  assert.doesNotMatch(dependabot, /package-ecosystem: uv/)
})

// The build chain and chokidar are taken as Dependabot proposes them.
test('the molda profile leaves only the major of electron alone, and a toolkit leaves none', async () => {
  const molda = await repo('molda')
  assert.equal(apply(molda, 'molda').status, 0)
  const ours = await readFile(join(molda, '.github/dependabot.yml'), 'utf8')
  const toolkit = await repo('molda-toolkit-torno')
  assert.equal(apply(toolkit, 'toolkit').status, 0)
  const theirs = await readFile(join(toolkit, '.github/dependabot.yml'), 'utf8')
  assert.doesNotMatch(theirs, /semver-major/)
  assert.deepEqual([...ours.matchAll(/dependency-name: (\S+)\n {8}update-types: \["version-update:semver-major"\]/g)].map((m) => m[1]), ['electron'])
})

test('a second run changes nothing and succeeds', async () => {
  const dir = await repo('molda-toolkit-pino', { engine: true })
  apply(dir, 'toolkit')
  const run = apply(dir, 'toolkit')
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /0 written/)
})

test('a file that differs stops the whole run, and --force replaces it', async () => {
  const dir = await repo('molda-toolkit-pino')
  await writeFile(join(dir, 'SECURITY.md'), 'mine\n')
  const refused = apply(dir, 'toolkit')
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /SECURITY\.md/)
  assert.equal(await readFile(join(dir, 'SECURITY.md'), 'utf8'), 'mine\n')
  assert.deepEqual(await tree(dir), ['SECURITY.md', 'package.json'])
  assert.equal(apply(dir, 'toolkit', '--force').status, 0)
  assert.notEqual(await readFile(join(dir, 'SECURITY.md'), 'utf8'), 'mine\n')
})

test('a link is never written through, with --force too', async () => {
  const dir = await repo('molda-toolkit-pino')
  const outside = await repo('elsewhere')
  await writeFile(join(outside, 'kept'), 'kept\n')
  await symlink(join(outside, 'kept'), join(dir, 'SECURITY.md'))
  await symlink(outside, join(dir, '.github'))
  const run = apply(dir, 'toolkit', '--force')
  assert.equal(run.status, 1)
  assert.equal(await readFile(join(outside, 'kept'), 'utf8'), 'kept\n')
  assert.deepEqual(await tree(outside), ['kept', 'package.json'])
})

test('refuses an unknown profile and a repository repos.json does not list', async () => {
  assert.equal(apply(await repo('molda'), 'other').status, 2)
  const unknown = apply(await repo('molda-toolkit-nobody'), 'toolkit')
  assert.equal(unknown.status, 1)
  assert.match(unknown.stderr, /repos\.json/)
})
