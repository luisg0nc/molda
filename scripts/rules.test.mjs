// The rules by area, `.claude/rules/*.md`. Claude Code loads one when it reads or edits a file that its `paths` name, so
// a rule whose paths match nothing is never read and nobody is told. These hold that each path still matches a file, that
// CLAUDE.md lists every rule, and that neither it nor a rule grows until all of it has to be read for a small change.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const FOLDER = join(ROOT, '.claude', 'rules')
const MOST_RULE_BYTES = 10 * 1024
const MOST_ROOT_BYTES = 25 * 1024

const names = readdirSync(FOLDER).filter((name) => name.endsWith('.md'))

/** The globs of a rule: its front matter is `paths:` and a quoted line for each, and nothing else. */
function pathsOf(name) {
  const front = /^---\npaths:\n((?: {2}- "[^"\n]+"\n)+)---\n/.exec(readFileSync(join(FOLDER, name), 'utf8'))
  assert.ok(front, `${name} does not begin with paths alone, each on a line of its own as   - "<glob>"`)
  return [...front[1].matchAll(/"([^"]+)"/g)].map((found) => found[1])
}

/** The files of this checkout that git has or would take. */
function tree() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    env,
    maxBuffer: 1 << 28
  })
  assert.equal(listed.status, 0, listed.stderr)
  return listed.stdout.split('\0').filter((path) => path && existsSync(join(ROOT, path)))
}

test('each path of a rule matches a file', () => {
  assert.ok(names.length > 0, 'there are no rules')
  const files = tree()
  const idle = names.flatMap((name) =>
    pathsOf(name)
      .filter((glob) => !files.some((file) => matchesGlob(file, glob)))
      .map((glob) => `${name}: ${glob}`)
  )
  assert.deepEqual(idle, [])
})

test('CLAUDE.md lists every rule, and no other', () => {
  const listed = [...readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8').matchAll(/^\| `([a-z-]+)` \|/gm)].map((row) => `${row[1]}.md`)
  assert.deepEqual(listed.sort(), [...names].sort())
})

test('no rule is over 10 KB, and CLAUDE.md is not over 25 KB', () => {
  const over = names.filter((name) => statSync(join(FOLDER, name)).size > MOST_RULE_BYTES)
  assert.deepEqual(over, [], 'split these by subject')
  const root = statSync(join(ROOT, 'CLAUDE.md')).size
  assert.ok(root <= MOST_ROOT_BYTES, `CLAUDE.md is ${root} bytes: move what holds for one area into its rule`)
})
