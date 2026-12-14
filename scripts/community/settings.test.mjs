// settings.sh, never against GitHub: GH is `echo` (the dry run) or a stand-in written here, and a `gh` that only fails
// is first on PATH.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('settings.sh', import.meta.url))
let work

before(async () => {
  work = await mkdtemp(join(tmpdir(), 'molda-settings-'))
  await writeFile(join(work, 'gh'), '#!/bin/sh\necho "the real gh was asked" >&2\nexit 99\n')
  // The stand-in: logs each call and its body, and answers the rulesets' lookup with one id for "main and dev".
  await writeFile(
    join(work, 'stand-in'),
    `#!/usr/bin/env bash
echo "CALL $*" >> "$LOG"
case " $* " in *" --input - "*) echo "BODY $(jq -c .)" >> "$LOG" ;; esac
if [[ -n "\${FAIL_ON:-}" && "$*" == *"$FAIL_ON"* ]]; then echo "refused" >&2; exit 1; fi
if [[ "$*" == *'select(.name == "main and dev")'* ]]; then echo 42; fi
if [[ "$*" == *'.[] | "\\(.id)'* ]]; then printf '42\\tmain and dev\\n7\\told rules\\n'; fi
`
  )
  await chmod(join(work, 'gh'), 0o755)
  await chmod(join(work, 'stand-in'), 0o755)
})
after(() => rm(work, { recursive: true, force: true }))

function settings(args, env = {}) {
  return spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${work}${delimiter}${process.env.PATH}`, GH: 'echo', ...env }
  })
}

/** The JSON bodies a run printed, in order. */
function bodies(out) {
  return [...out.matchAll(/^ {2}body: (.+)$/gm)].map((m) => JSON.parse(m[1]))
}

test('before: the dry run prints every call', () => {
  const run = settings(['luisg0nc/limite', 'before'])
  assert.equal(run.status, 0, run.stderr)
  const out = run.stdout
  for (const call of [
    'PUT repos/luisg0nc/limite/private-vulnerability-reporting',
    'PUT repos/luisg0nc/limite/vulnerability-alerts',
    'PUT repos/luisg0nc/limite/automated-security-fixes',
    'PATCH repos/luisg0nc/limite',
    'PUT repos/luisg0nc/limite/topics',
    'PUT repos/luisg0nc/limite/actions/permissions/workflow',
    'PUT repos/luisg0nc/limite/actions/permissions/fork-pr-contributor-approval'
  ]) {
    assert.match(out, new RegExp(`^api (-X )?${call}( |$)`, 'm'), call)
  }
  const [repository, topics, token, forks] = bodies(out)
  assert.deepEqual(repository.security_and_analysis, {
    secret_scanning: { status: 'enabled' },
    secret_scanning_push_protection: { status: 'enabled' }
  })
  assert.equal(repository.has_wiki, false)
  assert.equal(repository.has_projects, false)
  assert.equal(repository.homepage, 'https://molda.luisg.me/limite/')
  assert.match(repository.description, /^limite for MOLDA/)
  assert.deepEqual(topics, { names: ['molda-toolkit', 'fea', 'calculix', 'gmsh', 'python'] })
  assert.deepEqual(token, { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false })
  // Everyone from outside, every time: a merged typo fix buys nobody an unasked run.
  assert.deepEqual(forks, { approval_policy: 'all_external_contributors' })
})

test('before: ends by reading back every setting it touched', () => {
  const out = settings(['luisg0nc/limite', 'before']).stdout
  const state = out.slice(out.indexOf('== State'))
  for (const path of [
    'private-vulnerability-reporting',
    'vulnerability-alerts',
    'automated-security-fixes',
    'topics',
    'actions/permissions/workflow',
    'actions/permissions/fork-pr-contributor-approval'
  ]) {
    assert.match(state, new RegExp(`^api repos/luisg0nc/limite/${path}( |$)`, 'm'), path)
  }
  assert.match(state, /^api repos\/luisg0nc\/limite --jq .*security_and_analysis.*has_wiki.*has_projects.*description.*homepage/m)
  // Nothing was read, so the dry run says no setting is on or off.
  assert.doesNotMatch(state, /^(on|off\b.*)$/m)
})

test('after: code scanning and the two rulesets', () => {
  const run = settings(['luisg0nc/limite', 'after'])
  assert.equal(run.status, 0, run.stderr)
  const [scanning, branches, tags] = bodies(run.stdout)
  assert.deepEqual(scanning, {
    state: 'configured',
    query_suite: 'default',
    languages: ['javascript-typescript', 'python', 'actions']
  })

  assert.equal(branches.name, 'main and dev')
  assert.equal(branches.target, 'branch')
  assert.equal(branches.enforcement, 'active')
  assert.deepEqual(branches.bypass_actors, [])
  assert.deepEqual(branches.conditions.ref_name.include, ['refs/heads/main', 'refs/heads/dev'])
  assert.deepEqual(branches.rules.map((r) => r.type), ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'])
  assert.deepEqual(branches.rules[2].parameters, {
    dismiss_stale_reviews_on_push: false,
    require_code_owner_review: false,
    require_last_push_approval: false,
    required_approving_review_count: 0,
    required_review_thread_resolution: false
  })
  assert.deepEqual(branches.rules[3].parameters, {
    strict_required_status_checks_policy: false,
    required_status_checks: [{ context: 'Unit, typecheck, pack' }, { context: 'Engine' }, { context: 'Dependency review' }]
  })

  assert.equal(tags.name, 'release tags')
  assert.equal(tags.target, 'tag')
  assert.equal(tags.enforcement, 'active')
  assert.deepEqual(tags.bypass_actors, [])
  // The app's releases, and the SDK's: its tarball hangs from a tag of its own.
  assert.deepEqual(tags.conditions.ref_name.include, ['refs/tags/v*', 'refs/tags/sdk-v*'])
  // Never `creation`: with no bypass list it would stop the maintainer's own releases.
  assert.deepEqual(tags.rules, [{ type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'update' }])
})

test('after: molda takes no python', () => {
  const [scanning] = bodies(settings(['luisg0nc/molda', 'after']).stdout)
  assert.deepEqual(scanning.languages, ['javascript-typescript', 'actions'])
})

// A required check that no job reports would leave every pull request waiting, and MOLDA has no engine to test.
test('after: molda requires no check of an engine', () => {
  const [, branches] = bodies(settings(['luisg0nc/molda', 'after']).stdout)
  assert.deepEqual(
    branches.rules[3].parameters.required_status_checks.map((check) => check.context),
    ['Unit, typecheck, guard', 'E2E', 'SDK tarball', 'Package', 'Dependency review']
  )
})

test('after: a toolkit with no engine requires no check of one, and takes no python', () => {
  const [scanning, branches] = bodies(settings(['luisg0nc/guia', 'after']).stdout)
  assert.deepEqual(scanning.languages, ['javascript-typescript', 'actions'])
  assert.deepEqual(
    branches.rules[3].parameters.required_status_checks.map((check) => check.context),
    ['Unit, typecheck, pack', 'Dependency review']
  )
})

test('after: a ruleset of the same name is replaced, a new one made, and any other one named', async () => {
  const log = join(work, 'replace.log')
  const run = settings(['luisg0nc/torno', 'after'], { GH: join(work, 'stand-in'), LOG: log })
  assert.equal(run.status, 0, run.stderr)
  const calls = await readFile(log, 'utf8')
  assert.match(calls, /^CALL api -X PUT repos\/luisg0nc\/torno\/rulesets\/42 --input -$/m)
  assert.match(calls, /^CALL api -X POST repos\/luisg0nc\/torno\/rulesets --input -$/m)
  assert.doesNotMatch(calls, /-X DELETE/)
  assert.match(run.stdout, /not made by this script[\s\S]*old rules/)
})

test('a call that fails does not stop the rest, the state is still printed and the run fails', async () => {
  const log = join(work, 'fail.log')
  const run = settings(['luisg0nc/torno', 'before'], {
    GH: join(work, 'stand-in'),
    LOG: log,
    FAIL_ON: '-X PUT repos/luisg0nc/torno/vulnerability-alerts'
  })
  assert.equal(run.status, 1)
  const calls = await readFile(log, 'utf8')
  assert.match(calls, /fork-pr-contributor-approval --input -/)
  assert.match(run.stdout, /== State/)
  assert.match(run.stderr, /1 call failed/)
})

test('a failed lookup of the rulesets makes none', async () => {
  const log = join(work, 'lookup.log')
  const run = settings(['luisg0nc/torno', 'after'], { GH: join(work, 'stand-in'), LOG: log, FAIL_ON: 'select(.name' })
  assert.equal(run.status, 1)
  assert.doesNotMatch(await readFile(log, 'utf8'), /-X (POST|PUT) repos\/luisg0nc\/torno\/rulesets/)
})

test('refuses a repository repos.json does not list, and a missing half', () => {
  for (const args of [['luisg0nc/nobody', 'before'], ['limite', 'before'], ['luisg0nc/limite'], ['luisg0nc/limite', 'both']]) {
    const run = settings(args)
    assert.equal(run.status, 2, args.join(' '))
    assert.equal(run.stdout, '')
  }
})
