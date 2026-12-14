// Writes the security and community files into a repository's folder, from templates/common/, templates/<profile>/ and,
// where one toolkit has files of its own, templates/<name>/.
// A repository with a page in site/ also gets templates/pages/, the workflow that publishes it at the address repos.json
// names as its `pages`.
// What the repository gets are plain files: nothing there asks MOLDA for anything.
//
//   node scripts/community/apply.mjs <folder> <molda|toolkit> [--force]
//
// A file that is there and differs stops the whole run, with nothing written, unless --force is given. A link is never
// written through. The repository's name is its package.json's, and repos.json has the rest.

import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROFILES = ['molda', 'toolkit']
const TEMPLATES = fileURLToPath(new URL('templates/', import.meta.url))

/** A new major of each of these is taken by hand. */
const heldMajors = (...names) => names.map((name) => [name, 'version-update:semver-major'])

/** The dependency names Dependabot leaves alone: three's version is part of the SDK's contract. */
const IGNORED = {
  // A toolkit's `@molda/sdk` is a file on a release, which `package.json` names by its address: a newer one is taken
  // by hand.
  toolkit: [['three'], ['"@types/three"'], ['"@molda/sdk"']],
  molda: [
    ['three'],
    ['"@types/three"'],
    // Electron's major is taken by hand, with the Node and Chromium it brings.
    ...heldMajors('electron')
  ]
}

function ecosystem(name, directory, group, ignored = []) {
  const lines = [
    `  - package-ecosystem: ${name}`,
    `    directory: ${directory}`,
    // Work merges into dev. Security updates still go to the default branch, and do not read an entry that names one.
    '    target-branch: dev',
    '    schedule:',
    '      interval: weekly',
    '    open-pull-requests-limit: 5',
    '    groups:',
    `      ${group}-minor-and-patch:`,
    '        patterns: ["*"]',
    '        update-types: [minor, patch]'
  ]
  if (ignored.length > 0) lines.push('    ignore:')
  for (const [dependency, type] of ignored) {
    lines.push(`      - dependency-name: ${dependency}`)
    if (type) lines.push(`        update-types: ["${type}"]`)
  }
  return lines.join('\n')
}

/** A toolkit may have no engine: the folder's own `engine/pyproject.toml` says. */
const hasEngine = (target) => existsSync(join(target, 'engine', 'pyproject.toml'))

/** What CONTRIBUTING.md says of an engine's tests, after how to test: nothing where there is none. */
const ENGINE_TESTS = " Run the engine's tests too if you changed the\n   engine."

function ecosystems(target, profile) {
  const entries = [ecosystem('npm', '/', 'npm', IGNORED[profile])]
  if (hasEngine(target)) entries.push(ecosystem('uv', '/engine', 'uv'))
  entries.push(ecosystem('github-actions', '/', 'actions'))
  return entries.join('\n')
}

async function templates(dir) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...(await templates(path)))
    else found.push(path)
  }
  return found
}

function render(text, values, from) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`${from} has {{${key}}}, which nothing fills`)
    return values[key]
  })
}

/** What is at `path` under `root`: its text, or null when nothing is there. Throws at a link or at what is no file. */
async function read(root, path) {
  let at = root
  const parts = path.split(sep)
  for (const [i, part] of parts.entries()) {
    at = join(at, part)
    const stats = await lstat(at).catch((e) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (!stats) return null
    if (stats.isSymbolicLink()) throw new Error(`${relative(root, at)} is a link: nothing is written through one`)
    const last = i === parts.length - 1
    if (last ? !stats.isFile() : !stats.isDirectory()) {
      throw new Error(`${relative(root, at)} is in the way`)
    }
  }
  return readFile(at, 'utf8')
}

async function apply(target, profile, force) {
  const packageName = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')).name
  const name = String(packageName).replace(/^molda-toolkit-/, '')
  const repos = JSON.parse(await readFile(new URL('repos.json', import.meta.url), 'utf8'))
  if (!Object.hasOwn(repos, name)) throw new Error(`repos.json has no "${name}"`)
  if ((name === 'molda') !== (profile === 'molda')) throw new Error(`${name} does not take the ${profile} profile`)
  const values = {
    name,
    site: repos[name].website,
    ecosystems: ecosystems(target, profile),
    engineTests: hasEngine(target) ? ENGINE_TESTS : ''
  }

  // Every file is looked at before the first is written.
  const writes = []
  const differing = []
  let same = 0
  const own = existsSync(join(TEMPLATES, name)) ? [name] : []
  const site = existsSync(join(target, 'site', 'index.html'))
  if (site && !repos[name].pages) throw new Error(`${name} has a site/ and repos.json names no "pages" address for it`)
  // MOLDA's name is its profile's: one folder, taken once.
  for (const folder of new Set(['common', profile, ...own, ...(site ? ['pages'] : [])])) {
    for (const template of await templates(join(TEMPLATES, folder))) {
      const path = relative(join(TEMPLATES, folder), template)
      const text = render(await readFile(template, 'utf8'), values, path)
      const there = await read(target, path)
      if (there === text) same += 1
      else {
        if (there !== null && !force) differing.push(path)
        writes.push({ path, text })
      }
    }
  }
  if (differing.length > 0) {
    throw new Error(`these differ, so nothing was written (--force replaces them):\n  ${differing.sort().join('\n  ')}`)
  }
  for (const { path, text } of writes) {
    await mkdir(dirname(join(target, path)), { recursive: true })
    await writeFile(join(target, path), text)
  }
  console.log(`${name}: ${writes.length} written, ${same} already as the templates have them`)
}

const args = process.argv.slice(2)
const force = args.includes('--force')
const [target, profile, ...more] = args.filter((a) => a !== '--force')
if (!target || !PROFILES.includes(profile) || more.length > 0) {
  console.error(`usage: node scripts/community/apply.mjs <folder> <${PROFILES.join('|')}> [--force]`)
  process.exit(2)
}
try {
  await apply(resolve(target), profile, force)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
