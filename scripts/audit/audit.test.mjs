// The audit's tests. Each one runs audit.mjs on a repository it makes in a temporary folder.
//
// Whatever the audit should find is put together here from pieces, so that this file is no finding of its own when the
// audit runs on the repository it lives in.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const AUDIT = join(dirname(fileURLToPath(import.meta.url)), 'audit.mjs')
const EXPECTED = ['dev', 'example.com'].join('@')
const STRANGER = ['someone', 'elsewhere.org'].join('@')
const homePath = (root = 'home') => ['', root, 'alice', 'work', 'file'].join('/')

const scratch = mkdtempSync(join(tmpdir(), 'molda-audit-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const folder = (name) => mkdtempSync(join(scratch, `${name}-`))

// Nothing of the person's git setup reaches the repositories made here.
const gitEnv = (extra = {}) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Dev',
  GIT_AUTHOR_EMAIL: EXPECTED,
  GIT_COMMITTER_NAME: 'Dev',
  GIT_COMMITTER_EMAIL: EXPECTED,
  ...extra
})

function makeRepo() {
  const dir = folder('repo')
  const git = (args, env) => {
    const done = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv(env) })
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`)
    return done.stdout.trim()
  }
  git(['init', '-q', '-b', 'main'])
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  const commit = (message, env) => {
    git(['add', '-A', '-f'], env)
    git(['commit', '-q', '--allow-empty', '-m', message], env)
    return git(['rev-parse', 'HEAD'])
  }
  const remove = (path) => rmSync(join(dir, path))
  return { dir, git, write, commit, remove }
}

function wordsFile(...words) {
  const file = join(folder('words'), 'words.txt')
  writeFileSync(file, `${words.join('\n')}\n`)
  return file
}

/** Runs the audit with a PATH that has no gitleaks, unless the test puts one there. */
function audit(repo, { words, args = ['--expect', EXPECTED], path, env = {} } = {}) {
  const onlyGit = folder('bin')
  const git = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
  writeFileSync(join(onlyGit, 'git'), `#!/bin/sh\nexec '${git}' "$@"\n`)
  chmodSync(join(onlyGit, 'git'), 0o755)
  const clean = gitEnv(env)
  delete clean.MOLDA_AUDIT_WORDS
  if (words !== undefined) clean.MOLDA_AUDIT_WORDS = words
  clean.PATH = path ? [path, onlyGit].join(delimiter) : onlyGit
  const done = spawnSync(process.execPath, [AUDIT, repo, ...args], { encoding: 'utf8', env: clean })
  return { status: done.status, out: done.stdout, err: done.stderr }
}

/** The lines of one section of the report, by the words its heading begins with. */
function section(out, heading) {
  const lines = out.split('\n')
  const start = lines.findIndex((line) => line.startsWith(heading))
  assert.notEqual(start, -1, `no "${heading}" in:\n${out}`)
  const rest = lines.slice(start + 1)
  const end = rest.indexOf('')
  return rest.slice(0, end === -1 ? rest.length : end)
}

const short = (sha) => sha.slice(0, 10)

test('a clean repository exits 0', () => {
  const repo = makeRepo()
  repo.write('readme.md', 'Nothing to see.\nSettings go in settings.local.json under ~/.local/share.\n')
  repo.write('package.json', '{ "dependencies": { "three": "three@0.186.1", "icon": "icon@2x.png" } }\n')
  repo.commit('start')
  const { status, out, err } = audit(repo.dir, { words: wordsFile('zanzibar') })
  assert.equal(status, 0, out + err)
  assert.match(out, /Findings \(0\)/)
  assert.match(out, /gitleaks: not run/)
  assert.match(out, /Personal words: 1 /)
})

test('finds a word in a file deleted two commits ago', () => {
  const repo = makeRepo()
  repo.write('notes/old.txt', 'first line\nthe box called ZanziBar\n')
  const added = repo.commit('notes')
  repo.remove('notes/old.txt')
  repo.commit('drop the notes')
  repo.write('readme.md', 'hello\n')
  repo.commit('readme')
  const { status, out } = audit(repo.dir, { words: wordsFile('nothing', 'zanzibar') })
  assert.equal(status, 1, out)
  const [finding, ...more] = section(out, 'Findings (1)')
  assert.deepEqual(more, [])
  assert.match(finding, /personal word 2/)
  assert.match(finding, /notes\/old\.txt/)
  assert.match(finding, /line 2/)
  assert.ok(finding.includes(short(added)), finding)
})

test('finds a home path in a commit message', () => {
  const repo = makeRepo()
  repo.write('a.txt', 'a\n')
  const sha = repo.commit(`fix\n\nBuilt in ${homePath()}`)
  const { status, out } = audit(repo.dir)
  assert.equal(status, 1, out)
  const [finding] = section(out, 'Findings (1)')
  assert.match(finding, /home path/)
  assert.match(finding, /message, line 3/)
  assert.ok(finding.includes(short(sha)), finding)
  assert.ok(!out.includes(homePath()), out)
})

test('finds a forbidden path in history', () => {
  const repo = makeRepo()
  repo.write('docs/plans/one.md', 'plan\n')
  const added = repo.commit('plan')
  repo.remove('docs/plans/one.md')
  repo.write('docs/plans-public.md', 'not under the folder\n')
  repo.commit('drop the plan')
  const { status, out } = audit(repo.dir, { args: ['--expect', EXPECTED, '--forbid', 'docs/plans/'] })
  assert.equal(status, 1, out)
  const [finding, ...more] = section(out, 'Findings (1)')
  assert.deepEqual(more, [])
  assert.match(finding, /forbidden path/)
  assert.match(finding, /docs\/plans\/one\.md/)
  assert.ok(finding.includes(short(added)), finding)
})

test('forbids env files, keys and credentials without being told', () => {
  const repo = makeRepo()
  const names = ['.env', 'app/.env.production', 'certs/server.pem', 'ssh/id.KEY', 'credentials.json']
  for (const name of names) repo.write(name, 'x\n')
  repo.write('src/environment.ts', 'x\n')
  repo.write('src/monkey.ts', 'x\n')
  repo.commit('files')
  const { out } = audit(repo.dir)
  const findings = section(out, `Findings (${names.length})`)
  for (const name of names) assert.ok(findings.some((line) => line.includes(name)), `${name}:\n${out}`)
})

test('a path that only a merge commit ever held is seen', () => {
  const repo = makeRepo()
  repo.write('a.txt', 'a\n')
  repo.commit('a')
  repo.git(['checkout', '-q', '-b', 'side'])
  repo.write('b.txt', 'b\n')
  repo.commit('b')
  repo.git(['checkout', '-q', 'main'])
  repo.git(['merge', '-q', '--no-ff', '--no-commit', 'side'])
  repo.write('secret.pem', 'x\n')
  const merge = repo.commit('merge')
  repo.remove('secret.pem')
  repo.commit('gone')
  const { out } = audit(repo.dir)
  const [finding] = section(out, 'Findings (1)')
  assert.match(finding, /secret\.pem/)
  assert.ok(finding.includes(short(merge)), finding)
})

test('reports an author email not expected', () => {
  const repo = makeRepo()
  repo.write('a.txt', 'a\n')
  const env = { GIT_AUTHOR_EMAIL: STRANGER }
  const first = repo.commit('one', env)
  repo.commit('two', env)
  repo.commit('three')
  const { status, out } = audit(repo.dir)
  assert.equal(status, 1, out)
  const [finding, ...more] = section(out, 'Findings (1)')
  assert.deepEqual(more, [])
  assert.match(finding, /email not expected/)
  assert.match(finding, /author of 2 commits/)
  assert.ok(finding.includes(short(first)), finding)
  assert.ok(!out.includes(STRANGER), out)
})

test('what ends in two letters that are no country is no address: compressed bytes make such a run by chance', () => {
  const repo = makeRepo()
  // As a video's picture data holds one, between bytes that are no text.
  const chance = Buffer.concat([Buffer.from([0x9c, 0x6c]), Buffer.from(['J', 'Y.uh'].join('@')), Buffer.from([0x92, 0x64])])
  repo.write('clip.mp4', chance)
  repo.commit('a clip')
  const clean = audit(repo.dir)
  assert.equal(clean.status, 0, clean.out + clean.err)
  // A country's two letters, in either case, and a longer ending, are an address wherever they are.
  const real = [['j', 'y.pt'], ['j', 'y.UK'], ['j', 'y.uhh']].map((parts) => parts.join('@'))
  repo.write('clip.mp4', Buffer.concat([chance, Buffer.from(`\0${real.join('\0\n')}`)]))
  repo.commit('another')
  const { status, out } = audit(repo.dir)
  assert.equal(status, 1, out)
  const [finding, ...more] = section(out, 'Findings (1)')
  assert.deepEqual(more, [])
  assert.match(finding, /email not expected: clip\.mp4, lines 1, 2, 3 /)
})

test('an owner expects only their GitHub noreply address', () => {
  const repo = makeRepo()
  const noreply = ['1234+octo', 'users.noreply.github.com'].join('@')
  repo.commit('web', { GIT_AUTHOR_EMAIL: noreply, GIT_COMMITTER_EMAIL: noreply })
  assert.equal(audit(repo.dir, { args: ['--expect', 'octo'] }).status, 0)
  assert.equal(audit(repo.dir, { args: ['--expect', 'oct'] }).status, 1)
  repo.commit('mine', { GIT_AUTHOR_EMAIL: ['octo', 'elsewhere.org'].join('@'), GIT_COMMITTER_EMAIL: noreply })
  assert.equal(audit(repo.dir, { args: ['--expect', 'octo'] }).status, 1)
  assert.equal(audit(repo.dir, { args: ['--expect', 'octo', '--expect', '@elsewhere.org'] }).status, 0)
})

test('searches names, tag messages, taggers, ref names and file names', () => {
  const repo = makeRepo()
  repo.write('hosts/quokka.txt', 'nothing inside\n')
  repo.commit('one', { GIT_AUTHOR_NAME: 'Wombat Person' })
  repo.git(['tag', '-a', 'v1', '-m', 'released from numbat'], { GIT_COMMITTER_EMAIL: STRANGER })
  repo.git(['branch', 'try-dugong'])
  const { out } = audit(repo.dir, { words: wordsFile('wombat', 'numbat', 'dugong', 'quokka') })
  const findings = out.split('\n').filter((line) => line.startsWith('- '))
  const has = (...parts) => assert.ok(findings.some((line) => parts.every((p) => line.includes(p))), `${parts}:\n${out}`)
  has('personal word 1', 'author name')
  has('personal word 2', 'tag v1', 'message')
  has('email not expected', 'tagger')
  has('personal word 3', 'ref name')
  has('personal word 4', 'file name')
  for (const word of ['wombat', 'numbat', 'dugong', 'quokka']) assert.ok(!out.toLowerCase().includes(word), out)
})

test('a blob and a message only a tag holds are searched', () => {
  const repo = makeRepo()
  repo.commit('start')
  const loose = join(folder('loose'), 'loose.txt')
  writeFileSync(loose, 'zanzibar\n')
  const blob = repo.git(['hash-object', '-w', loose])
  repo.git(['tag', 'keeps-a-blob', blob])
  const { out } = audit(repo.dir, { words: wordsFile('zanzibar') })
  const [finding] = section(out, 'Findings (1)')
  assert.ok(finding.includes(short(blob)), finding)
})

test('finds addresses, hostnames, emails, keys and tokens', () => {
  const repo = makeRepo()
  const lines = {
    'a private address': ['192', '168', '1', '20'].join('.'),
    'a private address ten': ['10', '0', '0', '7'].join('.'),
    'a private address mid': ['172', '20', '3', '4'].join('.'),
    'a local hostname': `http://${['nas', 'local'].join('.')}/share`,
    'a lan hostname': ['printer', 'lan'].join('.'),
    'an email address': `write to ${STRANGER}.`,
    'a private key header': `${'-'.repeat(5)}BEGIN OPENSSH PRIVATE KEY${'-'.repeat(5)}`,
    'a token ghp': `ghp_${'a1B2'.repeat(9)}`,
    'a token pat': `github_pat_${'a1B2_'.repeat(9)}`,
    'a token sk': `key=${['sk', 'a1B2'.repeat(9)].join('-')}`,
    'a token akia': `AKIA${'ABCD1234'.repeat(2)}`,
    'a token slack': ['xoxb', '1234567890', 'abcdefABCDEF'].join('-'),
    'a home path mac': homePath('Users')
  }
  Object.values(lines).forEach((line, index) => repo.write(`f${index}.txt`, `${line}\n`))
  repo.write('harmless.txt', ['8.8.8.8', '172.32.0.1', '127.0.0.1', '110.1.2.3', 'task-' + 'abcdefgh'.repeat(4)].join('\n'))
  repo.commit('files')
  const { out } = audit(repo.dir)
  const findings = section(out, `Findings (${Object.keys(lines).length})`)
  Object.entries(lines).forEach(([name, line], index) => {
    assert.ok(findings.some((finding) => finding.includes(`f${index}.txt`)), `${name}:\n${out}`)
    assert.ok(!out.includes(line), `${name} is printed:\n${out}`)
  })
})

test('one finding for the versions of one file', () => {
  const repo = makeRepo()
  for (const n of [1, 2, 3]) {
    repo.write('notes.txt', `zanzibar ${n}\n`)
    repo.commit(`v${n}`)
  }
  const { out } = audit(repo.dir, { words: wordsFile('zanzibar') })
  const [finding, ...more] = section(out, 'Findings (1)')
  assert.deepEqual(more, [])
  assert.match(finding, /3 versions/)
})

test('lists every image', () => {
  const repo = makeRepo()
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3])
  repo.write('art/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n')
  const first = repo.commit('svg')
  repo.write('art/shot.PNG', png)
  repo.write('art/no-extension', Buffer.concat([png, Buffer.from([9])]))
  repo.write('photo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]))
  repo.write('big.bin', Buffer.alloc(1024 * 1024 + 1))
  repo.write('exactly.bin', Buffer.alloc(1024 * 1024, 1))
  const second = repo.commit('pictures')
  repo.remove('art/shot.PNG')
  repo.write('art/copy-of-logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n')
  repo.commit('gone')
  const { status, out } = audit(repo.dir)
  assert.equal(status, 0, out)
  const images = section(out, 'Images ever committed (5)')
  const line = (path) => images.find((entry) => entry.startsWith(`- ${path} `)) ?? assert.fail(`${path}:\n${out}`)
  assert.ok(line('art/logo.svg').includes(short(first)))
  assert.ok(line('art/shot.PNG').includes('12 bytes'))
  assert.ok(line('art/shot.PNG').includes(short(second)))
  line('art/no-extension')
  line('photo.jpg')
  line('art/copy-of-logo.svg')
  const large = section(out, 'Blobs over 1 MiB (1)')
  assert.match(large[0], /big\.bin .*1048577 bytes/)
})

test('never prints a word from the words file in a summary line', () => {
  const repo = makeRepo()
  repo.write('Zanzibar/zanzibar.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  repo.write('Zanzibar/zanzibar.env.pem', `Quokka was here, ${['quokka', 'zanzibar.example'].join('@')}\n`)
  repo.write('Zanzibar/big-quokka.bin', Buffer.alloc(1024 * 1024 + 1))
  repo.commit('zanzibar and QUOKKA', { GIT_AUTHOR_NAME: 'Quokka', GIT_AUTHOR_EMAIL: ['quokka', 'zanzibar.org'].join('@') })
  repo.git(['tag', '-a', 'zanzibar', '-m', 'quokka'])
  const words = wordsFile('zanzibar', '', 'quokka', 'João Ninguém')
  const args = ['--expect', EXPECTED, '--forbid', 'Zanzibar/']
  const { status, out, err } = audit(repo.dir, { words, args })
  assert.equal(status, 1)
  for (const text of [out, err]) assert.doesNotMatch(text, /zanzibar|quokka/i)
  // A word's number is its line in the file.
  assert.match(out, /personal word 1\b/)
  assert.match(out, /personal word 3\b/)
  assert.doesNotMatch(out, /personal word 2\b/)
})

test('a word with accents is found in either case and either Unicode form', () => {
  const repo = makeRepo()
  repo.write('a.txt', `JOÃO NINGUÉM\n`.normalize('NFD'))
  repo.commit('a')
  const { out } = audit(repo.dir, { words: wordsFile('João Ninguém') })
  assert.match(section(out, 'Findings (1)')[0], /a\.txt/)
})

// `İ` is one character that is two once it is in lower case, which would shift what is covered after it.
test('covers a word that comes after a letter that grows in lower case', () => {
  const repo = makeRepo()
  repo.write('İİİİİİİİ-zanzibar.pem', 'x\n')
  repo.commit('a')
  const { status, out } = audit(repo.dir, { words: wordsFile('zanzibar') })
  assert.equal(status, 1)
  assert.doesNotMatch(out, /zanzi|anzibar|zibar/i)
})

test('says when no words were searched', () => {
  const repo = makeRepo()
  repo.commit('a')
  const { status, out } = audit(repo.dir)
  assert.equal(status, 0)
  assert.match(out, /Personal words: NOT SEARCHED/)
})

test('exits 2, and not as if clean, when it cannot audit', () => {
  const repo = makeRepo()
  assert.equal(audit(repo.dir).status, 2, 'no commits')
  repo.commit('a')
  repo.commit('b')
  assert.equal(audit(folder('plain')).status, 2, 'no repository')
  assert.equal(audit(repo.dir, { words: join(scratch, 'not-there') }).status, 2, 'no words file')
  assert.equal(audit(repo.dir, { words: wordsFile('') }).status, 2, 'an empty words file')
  repo.write('words.txt', 'zanzibar\n')
  assert.equal(audit(repo.dir, { words: join(repo.dir, 'words.txt') }).status, 2, 'a words file in a repository')
  assert.equal(audit(repo.dir, { args: ['--forbid'] }).status, 2, 'a flag with no value')
  assert.equal(audit(repo.dir, { args: ['--force', 'x'] }).status, 2, 'an unknown flag')
  const shallow = join(folder('shallow'), 'clone')
  const done = spawnSync('git', ['clone', '-q', '--depth', '1', `file://${repo.dir}`, shallow], { env: gitEnv() })
  assert.equal(done.status, 0)
  assert.equal(audit(shallow).status, 2, 'a shallow clone')
})

test('writes nothing', () => {
  const repo = makeRepo()
  repo.write('a.txt', `${homePath()}\n`)
  repo.commit('a')
  const listing = () =>
    readdirSync(repo.dir, { recursive: true })
      .sort()
      .map((name) => {
        const stat = statSync(join(repo.dir, name))
        return `${name} ${stat.isDirectory() ? 'folder' : `${stat.size} ${stat.mtimeMs}`}`
      })
  const before = listing()
  audit(repo.dir)
  assert.deepEqual(listing(), before)
})

function fakeGitleaks(body) {
  const bin = folder('gitleaks')
  writeFileSync(join(bin, 'gitleaks'), `#!/bin/sh\nif [ "$1" = version ]; then echo 9.9.9; exit 0; fi\n${body}\n`)
  chmodSync(join(bin, 'gitleaks'), 0o755)
  return bin
}

test('runs gitleaks when it is on PATH', () => {
  const repo = makeRepo()
  const sha = repo.commit('a')
  const seen = join(folder('seen'), 'args')
  const clean = audit(repo.dir, { path: fakeGitleaks(`printf '%s\\n' "$@" > '${seen}'; echo '[]'`) })
  assert.equal(clean.status, 0, clean.out + clean.err)
  assert.match(clean.out, /gitleaks: ran \(9\.9\.9\)/)
  const args = spawnSync('/bin/cat', [seen], { encoding: 'utf8' }).stdout.split('\n')
  for (const arg of ['git', '--log-opts=--all', '--no-banner', '--redact']) assert.ok(args.includes(arg), `${arg}: ${args}`)

  const leak = JSON.stringify([
    { RuleID: 'generic-api-key', File: 'conf/zanzibar.txt', StartLine: 4, Commit: sha, Secret: 'REDACTED', Email: STRANGER }
  ])
  const found = audit(repo.dir, { path: fakeGitleaks(`echo '${leak}'; exit 99`), words: wordsFile('zanzibar') })
  assert.equal(found.status, 1, found.out + found.err)
  const [finding] = section(found.out, 'Findings (1)')
  assert.match(finding, /gitleaks generic-api-key/)
  assert.match(finding, /line 4/)
  assert.ok(finding.includes(short(sha)))
  assert.ok(!found.out.includes(STRANGER))
  assert.doesNotMatch(found.out, /zanzibar/)
})

test('a gitleaks that fails is not a clean one', () => {
  const repo = makeRepo()
  repo.commit('a')
  const { status, out } = audit(repo.dir, { path: fakeGitleaks('echo boom >&2; exit 1') })
  assert.equal(status, 2, out)
  assert.match(out, /gitleaks: FAILED/)
})

/** The report's lines about gitleaks: the status line and what follows it, up to the findings. */
const aboutGitleaks = (out) => {
  const lines = out.split('\n')
  const start = lines.findIndex((line) => line.startsWith('gitleaks: '))
  assert.notEqual(start, -1, out)
  return lines.slice(start + 1, lines.indexOf('', start))
}

const CONFIG = ['# made-up values', '[extend]', 'useDefault = true', '', '[[allowlists]]', "\tregexes = ['''^abc$''']"]
const PRINTED = ['  | # made-up values', '  | [extend]', '  | useDefault = true', '  | ', '  | [[allowlists]]', "  |   regexes = ['''^abc$''']"]

test("prints the tree's .gitleaks.toml beside the gitleaks status line", () => {
  const repo = makeRepo()
  repo.write('.gitleaks.toml', `${CONFIG.join('\r\n')}\r\n`)
  repo.commit('a')
  const { status, out } = audit(repo.dir, { path: fakeGitleaks("echo '[]'") })
  assert.equal(status, 0, out)
  assert.deepEqual(aboutGitleaks(out), ['gitleaks allowances: .gitleaks.toml of the audited tree, as gitleaks read it:', ...PRINTED])
})

test('says plainly that a tree has no .gitleaks.toml', () => {
  const repo = makeRepo()
  repo.commit('a')
  const { out } = audit(repo.dir, { path: fakeGitleaks("echo '[]'") })
  assert.deepEqual(aboutGitleaks(out), ['gitleaks allowances: the tree has no .gitleaks.toml, so gitleaks used its default rules'])
  // With no gitleaks nothing was let through, so nothing is said of it.
  assert.deepEqual(aboutGitleaks(audit(repo.dir).out), [])
})

test('the allowances are printed when gitleaks fails too, since a bad file is one way it does', () => {
  const repo = makeRepo()
  repo.write('.gitleaks.toml', 'not toml\n')
  repo.commit('a')
  const { status, out } = audit(repo.dir, { path: fakeGitleaks('exit 1') })
  assert.equal(status, 2, out)
  assert.ok(aboutGitleaks(out).includes('  | not toml'), out)
})

// gitleaks reads the file in the folder, whatever is committed, and a push sends what is committed.
test('prints the file gitleaks reads, and says when HEAD does not commit it so', () => {
  const NOT_SENT = 'not as HEAD commits it, so a push would not send it'
  const repo = makeRepo()
  repo.commit('a')
  repo.write('.gitleaks.toml', 'untracked = true\n')
  const gitleaks = fakeGitleaks("echo '[]'")
  const untracked = aboutGitleaks(audit(repo.dir, { path: gitleaks }).out)
  assert.deepEqual(untracked, [
    `gitleaks allowances: .gitleaks.toml of the audited tree, as gitleaks read it (${NOT_SENT}):`,
    '  | untracked = true'
  ])
  repo.commit('the file')
  assert.ok(!audit(repo.dir, { path: gitleaks }).out.includes(NOT_SENT))
  repo.write('.gitleaks.toml', 'changed = true\n')
  const changed = aboutGitleaks(audit(repo.dir, { path: gitleaks }).out)
  assert.ok(changed[0].includes(NOT_SENT), changed.join('\n'))
  assert.deepEqual(changed.slice(1), ['  | changed = true'])
  repo.remove('.gitleaks.toml')
  assert.deepEqual(aboutGitleaks(audit(repo.dir, { path: gitleaks }).out), [
    'gitleaks allowances: the tree has no .gitleaks.toml, so gitleaks used its default rules',
    'gitleaks allowances: HEAD commits a .gitleaks.toml that is not in the folder, so gitleaks did not read it'
  ])
})

test("prints the tree's .gitleaksignore too", () => {
  const repo = makeRepo()
  repo.write('.gitleaksignore', 'abc:conf.txt:generic-api-key:4\n')
  repo.commit('a')
  const { out } = audit(repo.dir, { path: fakeGitleaks("echo '[]'") })
  assert.deepEqual(aboutGitleaks(out).slice(1), [
    'gitleaks allowances: .gitleaksignore of the audited tree, as gitleaks read it:',
    '  | abc:conf.txt:generic-api-key:4'
  ])
})

test('an allowance that holds what the audit looks for is covered, like the rest of the report', () => {
  const repo = makeRepo()
  repo.write('.gitleaks.toml', `# zanzibar\nregexes = ['${homePath()}']\n`)
  repo.commit('a')
  const { out } = audit(repo.dir, { path: fakeGitleaks("echo '[]'"), words: wordsFile('zanzibar') })
  const printed = aboutGitleaks(out)
  assert.deepEqual(printed.slice(1, 2), ['  | # [word 1]'])
  assert.ok(!out.includes(homePath()) && !/zanzibar/i.test(out), out)
})

// Either would let through what the printed file does not say.
test("gitleaks is given no config and no ignore file but the audited tree's", () => {
  const repo = makeRepo()
  repo.commit('a')
  const seen = folder('seen')
  const gitleaks = fakeGitleaks(
    `printf '%s\\n' "$@" > '${seen}/args'; echo "\${GITLEAKS_CONFIG-unset} \${GITLEAKS_CONFIG_TOML-unset}" > '${seen}/env'; echo '[]'`
  )
  audit(repo.dir, { path: gitleaks, env: { GITLEAKS_CONFIG: '/elsewhere.toml', GITLEAKS_CONFIG_TOML: 'x = 1' } })
  assert.equal(readFileSync(join(seen, 'env'), 'utf8'), 'unset unset\n')
  const args = readFileSync(join(seen, 'args'), 'utf8').split('\n')
  assert.equal(args[args.indexOf('--gitleaks-ignore-path') + 1], repo.dir, String(args))
})

// public-candidate.sh and plans-repo.sh, each run on a repository made here.

const SCRIPTS = dirname(AUDIT)
const PLANS = ['docs', 'superpowers'].join('/')
const OWNER = ['luisg0nc', 'users.noreply.github.com'].join('@')
const REHEARSAL = 'a'.repeat(64)
const EMPTY_LOCK = '{ "format": 1, "toolkits": {} }\n'
const CLEAN_GITLEAKS = fakeGitleaks("echo '[]'")

function runScript(name, cwd, args, first = []) {
  const env = gitEnv({
    GIT_AUTHOR_NAME: 'Owner',
    GIT_AUTHOR_EMAIL: OWNER,
    GIT_COMMITTER_NAME: 'Owner',
    GIT_COMMITTER_EMAIL: OWNER,
    PATH: [...first, CLEAN_GITLEAKS, process.env.PATH].join(delimiter)
  })
  delete env.MOLDA_AUDIT_WORDS
  const done = spawnSync('bash', [join(SCRIPTS, name), ...args], { cwd, encoding: 'utf8', env })
  return { status: done.status, out: done.stdout, err: done.stderr }
}

const REHEARSAL_LOCK = `{ "format": 1, "toolkits": { "one": { "sha256": "${REHEARSAL}" } } }\n`

/** A checkout as the private one is: plans, the empty lock, and a `main` that is behind `dev`. */
function makeSource() {
  const repo = makeRepo()
  const owner = { GIT_AUTHOR_EMAIL: OWNER, GIT_COMMITTER_EMAIL: OWNER }
  repo.write('readme.md', 'the app\n')
  repo.write('.gitignore', `${PLANS}/\nbuilt/\n`)
  repo.write('toolkits.lock.json', EMPTY_LOCK)
  repo.commit('first', owner)
  repo.git(['branch', 'dev'])
  repo.git(['switch', '-q', 'dev'])
  repo.write(`${PLANS}/plans/one.md`, 'a plan\n')
  repo.write(`${PLANS}/specs/two.md`, 'a design\n')
  repo.write('.superpowers/notes.md', 'notes\n')
  repo.write('docs/guide.md', 'a guide\n')
  // Tracked although .gitignore names it: it is part of the tree, so it is part of the candidate.
  repo.write('built/kept.txt', 'kept\n')
  repo.write('bin/run.sh', '#!/bin/sh\n')
  chmodSync(join(repo.dir, 'bin', 'run.sh'), 0o755)
  const head = repo.commit('second', owner)
  repo.git(['switch', '-q', 'main'])
  return { ...repo, head }
}

const gitIn = (dir, ...args) => {
  const done = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv() })
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`)
  return done.stdout.trim()
}

const heldBy = (dir) => gitIn(dir, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n')

function candidate(source = makeSource(), args = []) {
  const out = join(folder('candidate'), 'out')
  const run = runScript('public-candidate.sh', source.dir, [out, ...args])
  return { ...run, dir: out, source }
}

test('the candidate is one commit', () => {
  const made = candidate()
  assert.equal(made.status, 0, made.out + made.err)
  assert.equal(gitIn(made.dir, 'rev-list', '--all', '--count'), '1')
  assert.equal(gitIn(made.dir, 'log', '--format=%s'), 'MOLDA 1.0.0')
  assert.equal(gitIn(made.dir, 'symbolic-ref', '--short', 'HEAD'), 'main')
  assert.equal(gitIn(made.dir, 'remote'), '')
  assert.equal(gitIn(made.dir, 'status', '--porcelain', '--ignored'), '')
  // The commit's hash, then the audit's report.
  assert.deepEqual(made.out.split('\n').slice(0, 2), [gitIn(made.dir, 'rev-parse', 'HEAD'), 'MOLDA audit'])
  assert.match(made.out, /^Findings \(0\)$/m)
})

test('the candidate holds no docs/superpowers', () => {
  const source = makeSource()
  source.write('built/untracked.txt', 'not committed\n')
  source.write('loose.txt', 'not committed\n')
  const made = candidate(source)
  assert.equal(made.status, 0, made.out + made.err)
  // Of `dev`, though the checkout is on `main`.
  assert.deepEqual(heldBy(made.dir), ['.gitignore', 'bin/run.sh', 'built/kept.txt', 'docs/guide.md', 'readme.md', 'toolkits.lock.json'])
  assert.match(gitIn(made.dir, 'ls-tree', 'HEAD', 'bin/run.sh'), /^100755 /)
  const names = readdirSync(made.dir, { recursive: true }).filter((name) => !name.startsWith('.git/'))
  assert.deepEqual(names.filter((name) => /superpowers|untracked|loose/.test(name)), [])
})

test("the candidate's lock is the ref's own, which is empty", () => {
  const source = makeSource()
  source.git(['switch', '-q', 'dev'])
  // Not committed, so no part of the ref.
  source.write('toolkits.lock.json', REHEARSAL_LOCK)
  const made = candidate(source)
  assert.equal(made.status, 0, made.out + made.err)
  assert.equal(readFileSync(join(made.dir, 'toolkits.lock.json'), 'utf8'), EMPTY_LOCK)
  assert.equal(gitIn(made.dir, 'rev-parse', 'HEAD:toolkits.lock.json'), gitIn(source.dir, 'rev-parse', 'dev:toolkits.lock.json'))
  const objects = gitIn(made.dir, 'cat-file', '--batch-all-objects', '--batch')
  assert.ok(objects.includes('the app'))
  assert.ok(!objects.includes(REHEARSAL))
})

test('a ref whose lock is not the empty one is refused, and nothing is made', () => {
  const owner = { GIT_AUTHOR_EMAIL: OWNER, GIT_COMMITTER_EMAIL: OWNER }
  for (const lock of [REHEARSAL_LOCK, `${EMPTY_LOCK}\n`, null]) {
    const source = makeSource()
    source.git(['switch', '-q', '-c', 'rehearsal', 'dev'])
    if (lock === null) source.git(['rm', '-q', 'toolkits.lock.json'])
    else source.write('toolkits.lock.json', lock)
    source.commit("the rehearsal's lock", owner)
    const made = candidate(source, ['rehearsal'])
    assert.equal(made.status, 2, made.out + made.err)
    assert.match(made.err, /the toolkits\.lock\.json of "rehearsal" is not the empty one/)
    assert.equal(made.out, '')
    assert.throws(() => statSync(made.dir))
  }
})

test('the candidate can be made of another ref', () => {
  const made = candidate(makeSource(), ['main'])
  assert.equal(made.status, 0, made.out + made.err)
  assert.deepEqual(heldBy(made.dir), ['.gitignore', 'readme.md', 'toolkits.lock.json'])
})

test('a finding in the candidate fails the run, after the hash and the report', () => {
  const source = makeSource()
  source.git(['switch', '-q', 'dev'])
  source.write('leak.txt', `${homePath()}\n`)
  source.commit('third', { GIT_AUTHOR_EMAIL: OWNER, GIT_COMMITTER_EMAIL: OWNER })
  const made = candidate(source)
  assert.equal(made.status, 1, made.out + made.err)
  assert.equal(made.out.split('\n')[0], gitIn(made.dir, 'rev-parse', 'HEAD'))
  assert.match(section(made.out, 'Findings (1)')[0], /home path: leak\.txt/)
})

test('the candidate is never made over anything, inside the checkout or of a ref that is not there', () => {
  const source = makeSource()
  const full = folder('full')
  writeFileSync(join(full, 'mine.txt'), 'mine\n')
  const over = runScript('public-candidate.sh', source.dir, [full])
  assert.equal(over.status, 2, over.out)
  assert.deepEqual(readdirSync(full), ['mine.txt'])

  const inside = runScript('public-candidate.sh', source.dir, [join(source.dir, 'out')])
  assert.equal(inside.status, 2, inside.out)
  assert.ok(!readdirSync(source.dir).includes('out'))

  const out = join(folder('candidate'), 'out')
  const nowhere = runScript('public-candidate.sh', source.dir, [out, 'no-such-ref'])
  assert.equal(nowhere.status, 2, nowhere.out)
  assert.throws(() => statSync(out))

  assert.equal(runScript('public-candidate.sh', source.dir, []).status, 2)
  assert.equal(runScript('public-candidate.sh', source.dir, [out, 'dev', 'more']).status, 2)
  // An empty folder that is there is taken.
  assert.equal(runScript('public-candidate.sh', source.dir, [folder('empty')]).status, 0)
})

/** A folder whose `realpath` refuses `-m`, as macOS's does. */
function realpathOfAMac() {
  const dir = folder('bsd')
  writeFileSync(join(dir, 'realpath'), '#!/bin/sh\necho "realpath: illegal option -- m" >&2\nexit 1\n')
  chmodSync(join(dir, 'realpath'), 0o755)
  return dir
}

for (const [which, first] of [['has -m', []], ['has no -m, as on macOS', [realpathOfAMac()]]]) {
  test(`where realpath ${which}, both repositories are made, and never inside the checkout by any way to it`, () => {
    const source = makeSource()
    source.git(['switch', '-q', 'dev'])
    const links = folder('links')
    symlinkSync(source.dir, join(links, 'checkout'))
    symlinkSync(join(source.dir, 'docs'), join(links, 'docs'))
    for (const name of ['public-candidate.sh', 'plans-repo.sh']) {
      // Not yet there, folders on the way included, beside a link and a `..` after one, which is the target's parent.
      const out = `${folder('made')}/new/./deeper`
      const made = runScript(name, source.dir, [out], first)
      assert.equal(made.status, 0, made.out + made.err)
      assert.equal(gitIn(out, 'rev-list', '--all', '--count'), '1')
      for (const inside of [`${source.dir}/out`, `${source.dir}/new/deeper`, `${links}/checkout/out`, `${links}/docs/../out`, 'out']) {
        const refused = runScript(name, source.dir, [inside], first)
        assert.equal(refused.status, 2, `${inside}: ${refused.out}${refused.err}`)
        assert.match(refused.err, /is inside the checkout/, inside)
      }
      assert.deepEqual(readdirSync(source.dir).filter((entry) => entry === 'out' || entry === 'new'), [])
    }
  })
}

function plans(source) {
  const out = join(folder('plans'), 'out')
  return { ...runScript('plans-repo.sh', source.dir, [out]), dir: out }
}

test("the plans' repository is one commit of the plans, at its root", () => {
  const source = makeSource()
  source.git(['switch', '-q', 'dev'])
  const made = plans(source)
  assert.equal(made.status, 0, made.out + made.err)
  assert.equal(gitIn(made.dir, 'rev-list', '--all', '--count'), '1')
  assert.equal(gitIn(made.dir, 'symbolic-ref', '--short', 'HEAD'), 'main')
  assert.equal(gitIn(made.dir, 'remote'), '')
  assert.equal(gitIn(made.dir, 'log', '--format=%s'), `plans imported from MOLDA ${source.head}`)
  assert.deepEqual(heldBy(made.dir), ['plans/one.md', 'specs/two.md'])
  assert.equal(made.out, `${gitIn(made.dir, 'rev-parse', 'HEAD')}\n2 files\n`)
})

// .gitignore names the folder, so a new plan that was never added by force is easy to leave behind.
test('a plan that is not committed stops the run', () => {
  for (const path of [`${PLANS}/plans/new.md`, `${PLANS}/plans/one.md`]) {
    const source = makeSource()
    source.git(['switch', '-q', 'dev'])
    source.write(path, 'changed\n')
    const made = plans(source)
    assert.equal(made.status, 2, made.out)
    assert.ok(made.err.includes(path), made.err)
    assert.throws(() => statSync(made.dir))
  }
})

test("the plans' repository needs plans, and is never made over anything", () => {
  const without = plans(makeSource())
  assert.equal(without.status, 2, without.out)
  assert.match(without.err, /holds no/)

  const source = makeSource()
  source.git(['switch', '-q', 'dev'])
  const full = folder('full')
  writeFileSync(join(full, 'mine.txt'), 'mine\n')
  assert.equal(runScript('plans-repo.sh', source.dir, [full]).status, 2)
  assert.deepEqual(readdirSync(full), ['mine.txt'])
  assert.equal(runScript('plans-repo.sh', source.dir, [join(source.dir, 'out')]).status, 2)
  assert.equal(runScript('plans-repo.sh', source.dir, []).status, 2)
})
