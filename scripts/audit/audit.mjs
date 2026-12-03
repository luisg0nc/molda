#!/usr/bin/env node
// The audit of a repository before it goes public. It reads every object reachable from every ref, prints a report and
// writes nothing. Exit 0: no finding. Exit 1: findings. Exit 2: it could not audit. README.md says how to use it.
//
// The report is made to be pasted, so it never holds matched text: no word, address, key or token. It names the kind
// and the place, and whatever of a place (a path, a ref's name) would match is covered.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  EMAIL,
  FORBIDDEN_NAMES,
  IMAGE_NAME,
  LARGE_BLOB_BYTES,
  TEXT_PATTERNS,
  isExpectedEmail,
  looksLikeImage
} from './patterns.mjs'

const USAGE = 'usage: node scripts/audit/audit.mjs <repo> [--forbid <path>]... [--expect <word>]...'
const LINES_NAMED = 5

class CannotAudit extends Error {}

function parseArgs(argv) {
  const forbid = []
  const expect = []
  const repos = []
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--forbid' || arg === '--expect') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new CannotAudit(`${arg} needs a value. ${USAGE}`)
      if (arg === '--expect') expect.push(value)
      else forbid.push(value)
    } else if (arg.startsWith('-')) throw new CannotAudit(`an unknown option. ${USAGE}`)
    else repos.push(arg)
  }
  if (repos.length !== 1) throw new CannotAudit(USAGE)
  return { repo: resolve(repos[0]), forbid, expect }
}

// A caller's own git variables (a hook has them) would point git at another repository. Replacement objects would
// hide what a push sends, and nothing here may fetch.
const GIT_ENV = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^GIT_(DIR|WORK_TREE|COMMON_DIR|NAMESPACE|OBJECT_DIRECTORY|INDEX_FILE|ALTERNATE_)/.test(key)
    )
  ),
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_NO_LAZY_FETCH: '1',
  GIT_OPTIONAL_LOCKS: '0'
}

function runGit(repo, args) {
  return spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: GIT_ENV, maxBuffer: 1 << 30 })
}

function git(repo, args) {
  const done = runGit(repo, args)
  if (done.status !== 0) throw new CannotAudit(`git ${args[0]} failed: ${(done.stderr || String(done.error)).trim()}`)
  return done.stdout
}

const lines = (text) => text.split('\n').filter(Boolean)

/**
 * Lower case that keeps every position where it was, since what is found in it is covered in the text itself. `İ` is
 * the one character whose lower case is longer.
 */
const lowerCase = (text) => text.replaceAll('İ', 'i').toLowerCase()

/** Case and Unicode form make no difference to a word. */
const fold = (text) => lowerCase(text.normalize('NFC'))

/** The personal words, each with its line in the file as its number, or null when none were named. */
function readWords() {
  const file = process.env.MOLDA_AUDIT_WORDS
  if (!file) return null
  let text
  let folderOfFile
  try {
    text = readFileSync(file, 'utf8')
    folderOfFile = dirname(realpathSync(file))
  } catch (error) {
    throw new CannotAudit(`the file MOLDA_AUDIT_WORDS names cannot be read (${error.code})`)
  }
  if (runGit(folderOfFile, ['rev-parse', '--is-inside-work-tree']).stdout?.trim() === 'true') {
    throw new CannotAudit('the file MOLDA_AUDIT_WORDS names is inside a git repository: keep it outside every one')
  }
  const words = text
    .replace(/^﻿/, '')
    .split('\n')
    .map((line, index) => ({ number: index + 1, word: fold(line.trim()) }))
    .filter(({ word }) => word !== '')
  if (words.length === 0) throw new CannotAudit('the file MOLDA_AUDIT_WORDS names holds no word')
  return words
}

function* matches(pattern, text) {
  for (const found of text.matchAll(pattern.regex)) {
    if (!pattern.keep || pattern.keep(found[0], text, found.index + found[0].length)) yield found
  }
}

function lineCounter(text) {
  let line = 1
  let from = 0
  // Asked with rising indexes only.
  return (index) => {
    for (let at = text.indexOf('\n', from); at !== -1 && at < index; at = text.indexOf('\n', from)) {
      line++
      from = at + 1
    }
    return line
  }
}

/** What a text holds, as kind to the lines it is on. */
function search(raw, { words, expect }) {
  const text = raw.normalize('NFC')
  const hits = new Map()
  const note = (kind, line) => (hits.get(kind) ?? hits.set(kind, new Set()).get(kind)).add(line)
  const lower = lowerCase(text)
  for (const { number, word } of words ?? []) {
    const lineOf = lineCounter(lower)
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
      note(`personal word ${number}`, lineOf(at))
    }
  }
  for (const pattern of [...TEXT_PATTERNS, EMAIL]) {
    const lineOf = lineCounter(text)
    for (const found of matches(pattern, text)) {
      if (pattern !== EMAIL) note(pattern.kind, lineOf(found.index))
      else if (!isExpectedEmail(found[0], expect)) note('email not expected', lineOf(found.index))
    }
  }
  return hits
}

/** Covers whatever of a line of the report would match: a place can hold what is looked for. */
function cover(line, words) {
  const text = line.normalize('NFC')
  const spans = []
  const lower = lowerCase(text)
  for (const { number, word } of words ?? []) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) {
      spans.push([at, at + word.length, `[word ${number}]`])
    }
  }
  for (const pattern of [...TEXT_PATTERNS, EMAIL]) {
    for (const found of matches(pattern, text)) {
      spans.push([found.index, found.index + found[0].length, `[${pattern.kind}]`])
    }
  }
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  let out = ''
  let done = 0
  for (const [start, end, label] of spans) {
    if (start >= done) out += text.slice(done, start) + label
    done = Math.max(done, end)
  }
  // A name may hold a newline, which would forge a line of the report.
  return (out + text.slice(done)).replace(/\p{Cc}/gu, '?')
}

/** Every object named, one at a time, as git cat-file gives them. */
async function* readObjects(repo, shas) {
  const child = spawn('git', ['-C', repo, 'cat-file', '--batch'], { env: GIT_ENV, stdio: ['pipe', 'pipe', 'ignore'] })
  const ended = new Promise((done) => child.on('close', done))
  child.stdin.on('error', () => {})
  child.stdin.end(shas.map((sha) => `${sha}\n`).join(''))
  let chunks = []
  let held = 0
  let header = null
  let read = 0
  const join = () => {
    if (chunks.length > 1) chunks = [Buffer.concat(chunks, held)]
    return chunks[0] ?? Buffer.alloc(0)
  }
  const drop = (buffer, count) => {
    chunks = [buffer.subarray(count)]
    held -= count
  }
  for await (const chunk of child.stdout) {
    chunks.push(chunk)
    held += chunk.length
    for (;;) {
      if (!header) {
        const buffer = join()
        const end = buffer.indexOf(10)
        if (end === -1) break
        const [sha, type, size] = buffer.toString('utf8', 0, end).split(' ')
        if (size === undefined) throw new CannotAudit(`the object ${sha} is not in the repository`)
        header = { sha, type, size: Number(size) }
        drop(buffer, end + 1)
      }
      // The content and the newline after it. The pieces are joined once, when all of it has come.
      if (held < header.size + 1) break
      const buffer = join()
      yield { ...header, content: buffer.subarray(0, header.size) }
      drop(buffer, header.size + 1)
      header = null
      read++
    }
  }
  if ((await ended) !== 0 || read !== shas.length) throw new CannotAudit('git cat-file did not give every object')
}

function treeEntries(content, shaBytes) {
  const entries = []
  for (let at = 0; at < content.length; ) {
    const space = content.indexOf(32, at)
    const nul = content.indexOf(0, space)
    entries.push({
      folder: content.toString('latin1', at, space) === '40000',
      name: content.toString('utf8', space + 1, nul),
      sha: content.toString('hex', nul + 1, nul + 1 + shaBytes)
    })
    at = nul + 1 + shaBytes
  }
  return entries
}

const SIGNATURE_BLOCK = /\n-----BEGIN (PGP|SSH) SIGNATURE-----[\s\S]*?-----END \1 SIGNATURE-----/g

/** A commit's or a tag's headers and message. A signature is base64, where a short word turns up by chance. */
function parseMeta(content) {
  const text = content.toString('utf8')
  const end = text.indexOf('\n\n')
  const head = end === -1 ? text : text.slice(0, end)
  const headers = []
  for (const line of head.split('\n')) {
    if (line.startsWith(' ') && headers.length > 0) headers.at(-1).value += `\n${line.slice(1)}`
    else {
      const space = line.indexOf(' ')
      headers.push({ key: line.slice(0, space), value: line.slice(space + 1) })
    }
  }
  return {
    headers: headers
      .filter(({ key }) => !key.startsWith('gpgsig'))
      .map(({ key, value }) => ({ key, value: value.replace(SIGNATURE_BLOCK, '') })),
    message: (end === -1 ? '' : text.slice(end + 2)).replace(SIGNATURE_BLOCK, '')
  }
}

const header = (meta, key) => meta.headers.find((entry) => entry.key === key)?.value

function decode(content) {
  const bom = content.length >= 2 ? content.readUInt16BE(0) : 0
  if (bom === 0xfffe) return content.toString('utf16le', 2)
  if (bom === 0xfeff) {
    return Buffer.from(content.subarray(2, content.length - (content.length % 2))).swap16().toString('utf16le')
  }
  return content.toString('utf8')
}

const short = (sha) => sha.slice(0, 10)
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const onLines = (set) => {
  const all = [...set].sort((a, b) => a - b)
  const more = all.length > LINES_NAMED ? ` and ${all.length - LINES_NAMED} more` : ''
  return `line${all.length === 1 ? '' : 's'} ${all.slice(0, LINES_NAMED).join(', ')}${more}`
}

function openRepo(repo) {
  const inside = runGit(repo, ['rev-parse', '--git-dir'])
  if (inside.error?.code === 'ENOENT') throw new CannotAudit('git is not on PATH')
  if (inside.status !== 0) throw new CannotAudit('not a git repository')
  if (git(repo, ['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    throw new CannotAudit('a shallow clone does not hold its history: audit a full one')
  }
  // Parents before children, so the first commit that is seen to hold a thing is the oldest.
  const commits = lines(git(repo, ['rev-list', '--all', '--reverse', '--topo-order']))
  if (commits.length === 0) throw new CannotAudit('the repository has no commit')
  const objects = [
    ...new Set(lines(git(repo, ['rev-list', '--all', '--objects', '--no-object-names'])).concat(commits))
  ]
  const refs = lines(git(repo, ['for-each-ref', '--format=%(refname)%09%(objectname)'])).map((line) => {
    const [name, sha] = line.split('\t')
    return { name, sha }
  })
  return { commits, objects, refs }
}

async function auditObjects(repo, { words, forbid, expect }) {
  const { commits, objects, refs } = openRepo(repo)
  const looked = { words, expect }
  const trees = new Map()
  const commitMeta = new Map()
  const tags = new Map()
  const blobs = new Map()
  for await (const { sha, type, content } of readObjects(repo, objects)) {
    if (type === 'tree') trees.set(sha, treeEntries(content, sha.length / 2))
    else if (type === 'commit') commitMeta.set(sha, parseMeta(content))
    else if (type === 'tag') tags.set(sha, parseMeta(content))
    else {
      blobs.set(sha, {
        size: content.length,
        image: looksLikeImage(content),
        hits: search(decode(content), looked),
        placed: false
      })
    }
  }

  const findings = []
  /** Findings of paths and contents, one for each kind and path, whatever the versions. */
  const grouped = new Map()
  const group = (kind, path, first) => {
    const key = `${kind}\0${path}`
    const found = grouped.get(key) ?? { kind, path, first, versions: new Map() }
    grouped.set(key, found)
    return found
  }
  const images = []
  const large = []
  const seenPaths = new Set()
  const seenEntries = new Set()

  const where = (first) => (first ? `first in commit ${short(first)}` : 'held by a ref, in no commit')

  const seeBlob = (sha, path, first) => {
    const blob = blobs.get(sha)
    if (!blob) return // A submodule's commit is no object of this repository.
    blob.placed = true
    for (const [kind, set] of blob.hits) group(kind, path, first).versions.set(sha, set)
    if (blob.image || IMAGE_NAME.test(path)) images.push({ path, sha, size: blob.size, first })
    if (blob.size > LARGE_BLOB_BYTES) large.push({ path, sha, size: blob.size, first })
  }

  const seePath = (path, name, first) => {
    if (seenPaths.has(path)) return
    seenPaths.add(path)
    // The name alone: the folders above it were looked at as paths of their own.
    for (const kind of search(name, looked).keys()) group(`${kind} in a file name`, path, first)
  }

  const forbidden = (path, first) => {
    for (const entry of forbid) {
      const folder = entry.replace(/\/+$/, '')
      if (path === folder || path.startsWith(`${folder}/`)) {
        findings.push({ kind: `forbidden path (--forbid ${entry})`, path, first })
      }
    }
    const rule = FORBIDDEN_NAMES.find(({ regex }) => path.split('/').some((part) => regex.test(part)))
    if (rule) findings.push({ kind: `forbidden path (${rule.label})`, path, first })
  }
  const seenFiles = new Set()

  const walk = (tree, prefix, first) => {
    for (const { folder, name, sha } of trees.get(tree) ?? []) {
      const path = prefix + name
      const key = `${sha}\0${path}`
      if (seenEntries.has(key)) continue
      seenEntries.add(key)
      seePath(path, name, first)
      if (folder) walk(sha, `${path}/`, first)
      else {
        if (!seenFiles.has(path)) {
          seenFiles.add(path)
          forbidden(path, first)
        }
        seeBlob(sha, path, first)
      }
    }
  }
  for (const sha of commits) walk(header(commitMeta.get(sha), 'tree'), '', sha)
  // What only a ref holds: a tag of a tree or of a file.
  const pointed = [...refs.map(({ sha }) => sha), ...[...tags.values()].map((meta) => header(meta, 'object'))]
  for (const sha of pointed) if (trees.has(sha)) walk(sha, '', null)
  for (const [sha, blob] of blobs) if (!blob.placed) seeBlob(sha, `(blob ${short(sha)}, with no path)`, null)

  for (const { kind, path, first, versions } of grouped.values()) {
    if (versions.size === 0) {
      findings.push({ kind, path, first })
      continue
    }
    const [blob, set] = versions.entries().next().value
    const many = versions.size > 1 ? `, ${versions.size} versions, the first of them` : ''
    findings.push({ kind, path, first, detail: `${onLines(set)}${many} (blob ${short(blob)})` })
  }
  const report = findings.map(({ kind, path, first, detail }) =>
    [kind, `: ${path}`, detail ? `, ${detail}` : '', `, ${where(first)}`].join('')
  )

  // Who wrote each commit and tag. One line for each address and role, since one address is often on every commit.
  const strangers = new Map()
  const numbers = new Map()
  /** What a name or an address holds, one line for each kind, however many commits carry it. */
  const said = new Map()
  const say = (kind, part, noun, name) => {
    const key = `${kind}\0${part}\0${noun}`
    const entry = said.get(key) ?? { kind, part, noun, count: 0, first: name }
    entry.count++
    said.set(key, entry)
  }
  const ident = (value, role, noun, name) => {
    const found = /^(.*?) ?<([^>]*)>/.exec(value ?? '')
    if (!found) return
    const [, person, email] = found
    if (!isExpectedEmail(email, expect)) {
      const number = numbers.get(email.toLowerCase()) ?? numbers.size + 1
      numbers.set(email.toLowerCase(), number)
      const key = `${number}\0${role}`
      const entry = strangers.get(key) ?? { number, role, noun, count: 0, first: name }
      entry.count++
      strangers.set(key, entry)
    }
    for (const kind of search(person, looked).keys()) say(kind, `${role} name`, noun, name)
    // The address itself is held against --expect above; the rest of the patterns still apply to it.
    for (const kind of search(email, looked).keys()) {
      if (kind !== 'email not expected') say(kind, `${role} email`, noun, name)
    }
  }
  const text = (value, part, place) => {
    for (const [kind, set] of search(value, looked)) report.push(`${kind}: ${place}, ${part}, ${onLines(set)}`)
  }

  for (const sha of commits) {
    const meta = commitMeta.get(sha)
    const place = `commit ${short(sha)}`
    ident(header(meta, 'author'), 'author', 'commit', short(sha))
    ident(header(meta, 'committer'), 'committer', 'commit', short(sha))
    text(meta.message, 'message', place)
    for (const { key, value } of meta.headers) {
      if (!['tree', 'parent', 'author', 'committer'].includes(key)) text(value, `header ${key}`, place)
    }
  }
  for (const [sha, meta] of tags) {
    const name = header(meta, 'tag') ?? short(sha)
    const place = `tag ${name} (${short(sha)})`
    ident(header(meta, 'tagger'), 'tagger', 'tag', short(sha))
    text(name, 'name', place)
    text(meta.message, 'message', place)
  }
  for (const { name } of refs) {
    for (const kind of search(name, looked).keys()) report.push(`${kind}: ref name ${name}`)
  }
  for (const { kind, part, noun, count, first } of said.values()) {
    report.push(`${kind}: ${part} of ${plural(count, noun)}, the first ${first}`)
  }
  for (const { number, role, noun, count, first } of strangers.values()) {
    report.push(`email not expected (address ${number}): ${role} of ${plural(count, noun)}, the first ${first}`)
  }

  const counted = [
    plural(commits.length, 'commit'),
    plural(tags.size, 'annotated tag'),
    plural(blobs.size, 'blob'),
    plural(seenPaths.size, 'path'),
    plural(refs.length, 'ref')
  ].join(', ')
  return { findings: report, images, large, counted }
}

// gitleaks takes either of these before the repository's own file, which is the one the report prints.
const GITLEAKS_ENV = { ...GIT_ENV }
delete GITLEAKS_ENV.GITLEAKS_CONFIG
delete GITLEAKS_ENV.GITLEAKS_CONFIG_TOML

/** A file of the folder, or null where there is none. */
function inFolder(repo, name) {
  try {
    return { text: readFileSync(resolve(repo, name), 'utf8') }
  } catch (error) {
    return error.code === 'ENOENT' ? null : { error: error.code }
  }
}

/** The same file as HEAD commits it, or null. */
function inHead(repo, name) {
  const entry = runGit(repo, ['ls-tree', 'HEAD', '--', name]).stdout?.split(/\s+/)
  return entry?.[1] === 'blob' ? git(repo, ['cat-file', 'blob', entry[2]]) : null
}

/**
 * What the repository itself tells gitleaks to let through, for the report. gitleaks reads the files in the folder,
 * committed or not, so those are what is printed, and where HEAD differs the report says so.
 */
function allowances(repo) {
  const report = []
  const say = (words) => report.push(`gitleaks allowances: ${words}`)
  for (const name of ['.gitleaks.toml', '.gitleaksignore']) {
    const held = inFolder(repo, name)
    const committed = inHead(repo, name)
    if (!held) {
      if (name === '.gitleaks.toml') say(`the tree has no ${name}, so gitleaks used its default rules`)
      if (committed !== null) say(`HEAD commits a ${name} that is not in the folder, so gitleaks did not read it`)
    } else if (held.error) say(`${name} of the audited tree is there and cannot be read (${held.error})`)
    else {
      const unsent = held.text === committed ? '' : ' (not as HEAD commits it, so a push would not send it)'
      say(`${name} of the audited tree, as gitleaks read it${unsent}:`)
      // Each line is set in, so that none reads as a line of the report's own.
      for (const line of held.text.replace(/\r?\n$/, '').split(/\r?\n/)) report.push(`  | ${line.replaceAll('\t', '  ')}`)
    }
  }
  return report
}

/** gitleaks' own search for secrets. It is given no report file to write, and its report is not passed on. */
function runGitleaks(repo) {
  const version = spawnSync('gitleaks', ['version'], { encoding: 'utf8', env: GIT_ENV })
  if (version.error?.code === 'ENOENT') return { status: 'not run: gitleaks is not on PATH', allowed: [], findings: [] }
  const name = version.stdout?.trim() || 'version unknown'
  const done = spawnSync(
    'gitleaks',
    // Its own 1 means a leak or a failure alike, so a leak is given a number of its own.
    [
      'git',
      '--log-opts=--all',
      '--no-banner',
      '--redact',
      '--exit-code',
      '99',
      '--report-format',
      'json',
      '--report-path',
      '-',
      // By default it also takes the .gitleaksignore of the folder the audit is run from.
      '--gitleaks-ignore-path',
      repo,
      repo
    ],
    { encoding: 'utf8', env: GITLEAKS_ENV, maxBuffer: 1 << 28 }
  )
  const allowed = allowances(repo)
  const failed = { status: `FAILED (${name}): run it by hand to see why`, allowed, findings: [], failed: true }
  if (done.status !== 0 && done.status !== 99) return failed
  let leaks
  try {
    leaks = JSON.parse(done.stdout || '[]') ?? []
  } catch {
    return failed
  }
  if (done.status === 99 && leaks.length === 0) return failed
  return {
    status: `ran (${name})`,
    allowed,
    findings: leaks.map(
      (leak) =>
        `gitleaks ${leak.RuleID}: ${leak.File}, line ${leak.StartLine}, commit ${short(String(leak.Commit))}`
    )
  }
}

async function main() {
  let words = null
  const print = (line = '') => process.stdout.write(`${cover(line, words)}\n`)
  try {
    words = readWords()
    const { repo, forbid, expect } = parseArgs(process.argv.slice(2))
    const { findings, images, large, counted } = await auditObjects(repo, { words, forbid, expect })
    const gitleaks = runGitleaks(repo)
    findings.push(...gitleaks.findings)

    print('MOLDA audit')
    print(`Searched: ${counted}`)
    print(
      words
        ? `Personal words: ${words.length} from the file MOLDA_AUDIT_WORDS names (a word's number is its line)`
        : 'Personal words: NOT SEARCHED, MOLDA_AUDIT_WORDS is not set'
    )
    print(`gitleaks: ${gitleaks.status}`)
    for (const line of gitleaks.allowed) print(line)
    print()
    print(`Findings (${findings.length})`)
    for (const finding of findings) print(`- ${finding}`)
    const files = (title, entries) => {
      print()
      print(`${title} (${entries.length})`)
      for (const { path, size, sha, first } of entries) {
        const since = first ? `first in commit ${short(first)}` : 'in no commit'
        print(`- ${path} | ${size} bytes | ${since} | blob ${short(sha)}`)
      }
    }
    files('Images ever committed', images)
    files('Blobs over 1 MiB', large)
    process.exitCode = gitleaks.failed ? 2 : findings.length > 0 ? 1 : 0
  } catch (error) {
    // The message alone: it can name a path, so it is covered like the rest.
    const reason = error instanceof CannotAudit ? error.message : `${error.name}: ${error.message}`
    process.stderr.write(`${cover(`audit: ${reason}`, words)}\n`)
    process.exitCode = 2
  }
}

await main()
