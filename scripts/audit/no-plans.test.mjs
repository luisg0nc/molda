// The tree the public candidate has: this checkout without the plans. It is held here on a copy, in a temporary folder,
// of what git would put in a commit, so that it fails where the fault is made and not on the day the candidate is. In
// the candidate itself the same tests look at the candidate. That it installs, builds, typechecks and tests with none of
// the plans is seen by running those in a candidate.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const FOLDER = ['docs', 'superpowers'].join('/')
/** The files that have to name the folder, since keeping it out is their work. Not one may name anything in it. */
const KEEP_IT_OUT = new Set([
  '.gitignore',
  'scripts/audit/README.md',
  'scripts/audit/audit.test.mjs',
  'scripts/audit/no-plans.test.mjs',
  'scripts/audit/plans-repo.sh',
  'scripts/audit/public-candidate.sh'
])
/** A path or a link into the folder, from the root or from beside it. `.superpowers/`, a scratch folder, is another. */
const INTO = /(?<!\.)superpowers\/(?=[A-Za-z0-9_<*{])/

const scratch = mkdtempSync(join(tmpdir(), 'molda-no-plans-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** The paths git would commit from this checkout, but for the plans and what sits beside them. */
function pushed() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    env,
    maxBuffer: 1 << 28
  })
  assert.equal(listed.status, 0, listed.stderr)
  return listed.stdout
    .split('\0')
    .filter((path) => path && !path.startsWith(`${FOLDER}/`) && !path.startsWith('.superpowers/'))
    .filter((path) => existsSync(join(ROOT, path)) && !lstatSync(join(ROOT, path)).isDirectory())
}

const paths = pushed()

test('.gitignore keeps the plans out of the public tree', () => {
  assert.match(readFileSync(join(ROOT, '.gitignore'), 'utf8'), new RegExp(`^${FOLDER}/$`, 'm'))
})

test('nothing needs a file of docs/superpowers', () => {
  assert.ok(paths.includes('CLAUDE.md') && paths.includes('README.md'), 'the tree was not listed')
  const naming = []
  for (const path of paths) {
    if (lstatSync(join(ROOT, path)).isSymbolicLink()) continue
    const bytes = readFileSync(join(ROOT, path))
    if (bytes.includes(0)) continue
    const lines = bytes.toString('utf8').split('\n')
    lines.forEach((line, i) => {
      if (INTO.test(line) || (!KEEP_IT_OUT.has(path) && line.includes(FOLDER))) naming.push(`${path}:${i + 1}`)
    })
  }
  assert.deepEqual(naming, [])
})

test("MOLDA's tree holds its security and community files", () => {
  const tree = join(scratch, 'molda')
  for (const path of paths) {
    mkdirSync(dirname(join(tree, path)), { recursive: true })
    cpSync(join(ROOT, path), join(tree, path), { verbatimSymlinks: true })
  }
  const env = { ...process.env }
  // Set by the `node --test` around this one, it would make the inner run report to nobody.
  delete env.NODE_TEST_CONTEXT
  delete env.COMMUNITY_TARGET
  const held = spawnSync(process.execPath, [join(ROOT, 'scripts/community/workflows.test.mjs'), tree], {
    encoding: 'utf8',
    env
  })
  assert.equal(held.status, 0, held.stdout + held.stderr)
  assert.match(held.stdout, /every uses is pinned/)

  // Applied, not written by hand: the templates have nothing more to write.
  const applied = spawnSync(process.execPath, [join(ROOT, 'scripts/community/apply.mjs'), tree, 'molda'], {
    encoding: 'utf8',
    env
  })
  assert.equal(applied.status, 0, applied.stderr)
  assert.match(applied.stdout, /: 0 written/)
})
