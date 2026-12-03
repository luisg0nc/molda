// What npm gets: the output of `pnpm pack`, which runs `prepack` and applies `publishConfig` to the packed
// `package.json`. In the workspace `exports` still name `src/`, which `nodom.test.ts` holds.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { parseManifest } from './src/manifest'
import { THREE_VERSION } from './src/version'

const SDK = resolve(__dirname)
const source = JSON.parse(readFileSync(join(SDK, 'package.json'), 'utf8')) as {
  devDependencies: Record<string, string>
  peerDependencies: Record<string, string>
}
const scratch = mkdtempSync(join(tmpdir(), 'molda-sdk-pack-'))
/** The packed file, and the folder it is unpacked into. */
let tarball = ''
const unpacked = join(scratch, 'unpacked')
/** What a build of a source that is gone since would have left behind. */
const stale = join(SDK, 'dist/gone.js')

beforeAll(() => {
  mkdirSync(join(SDK, 'dist'), { recursive: true })
  writeFileSync(stale, '')
  execFileSync('pnpm', ['pack', '--pack-destination', scratch], { cwd: SDK, stdio: 'pipe' })
  tarball = join(scratch, readdirSync(scratch).find((name) => name.endsWith('.tgz'))!)
  mkdirSync(unpacked)
  execFileSync('tar', ['-xzf', tarball, '-C', unpacked])
}, 120_000)
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const packed = (path: string) => join(unpacked, 'package', path)
const listed = () => execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).split('\n').filter(Boolean).map((path) => path.replace(/^package\//, ''))

test('the packed list', () => {
  const files = listed()
  for (const wanted of ['dist/index.js', 'dist/index.d.ts', 'dist/ui.js', 'dist/ui.d.ts', 'README.md', 'LICENSE', 'package.json', 'bin/molda-pack.mjs', 'bin/tar.mjs']) {
    expect(files).toContain(wanted)
  }
  expect(files.filter((path) => /^src\/|\.test\.|\.test-d\.|(^|\/)tsconfig[^/]*\.json$|node_modules/.test(path))).toEqual([])
  expect(existsSync(stale)).toBe(false)
  expect(files).not.toContain('dist/gone.js')
})

test('the licence is the repository\'s', () => {
  expect(readFileSync(packed('LICENSE'), 'utf8')).toBe(readFileSync(join(SDK, '../LICENSE'), 'utf8'))
})

test('the packed package.json names dist in exports, for both entries', () => {
  const manifest = JSON.parse(readFileSync(packed('package.json'), 'utf8')) as Record<string, unknown>
  expect(manifest.exports).toEqual({
    '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    './ui': { types: './dist/ui.d.ts', default: './dist/ui.js' }
  })
  expect(manifest).not.toHaveProperty('private')
})

/** A project of its own outside the workspace, with the packed file installed in it. */
function consumer(): string {
  const dir = join(scratch, 'consumer')
  if (existsSync(dir)) return dir
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'consumer',
      private: true,
      type: 'module',
      dependencies: {
        '@molda/sdk': `file:${tarball}`,
        '@types/node': source.devDependencies['@types/node'],
        '@types/three': source.peerDependencies['@types/three'],
        three: THREE_VERSION,
        zod: source.devDependencies.zod
      }
    })
  )
  execFileSync('pnpm', ['install', '--prefer-offline', '--ignore-workspace', '--no-frozen-lockfile'], { cwd: dir, stdio: 'pipe' })
  writeFileSync(
    join(dir, 'uses.ts'),
    [
      "import { parseManifest, type MainHost } from '@molda/sdk'",
      "import { THEME_TOKENS, type UiHost } from '@molda/sdk/ui'",
      'export const read: typeof parseManifest = parseManifest',
      'export const tokens: readonly string[] = THEME_TOKENS',
      'export type Hosts = [MainHost, UiHost]',
      ''
    ].join('\n')
  )
  return dir
}

test("the README's toolkit typechecks against the packed file, and its manifest parses", { timeout: 180_000 }, () => {
  const readme = readFileSync(packed('README.md'), 'utf8')
  const block = (language: string) => readme.match(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``))![1]!
  const dir = consumer()
  writeFileSync(join(dir, 'toolkit.ts'), block('ts'))
  const run = spawnSync(join(SDK, 'node_modules/.bin/tsc'), ['--ignoreConfig', 'toolkit.ts', '--strict', '--noEmit', '--module', 'ESNext', '--moduleResolution', 'bundler', '--target', 'ES2023', '--types', 'node'], { cwd: dir, encoding: 'utf8' })
  expect(run.stdout).toBe('')
  expect(run.status).toBe(0)
  const parsed = parseManifest(JSON.parse(block('json')))
  expect(parsed.ok).toBe(true)
  expect(parsed).not.toHaveProperty('warnings')
})

// `nodenext` is how plain Node resolves, which asks every relative path of the declarations for its extension.
test.each(['bundler', 'nodenext'])('a strict project typechecks both entries (%s)', { timeout: 180_000 }, (resolution) => {
  const dir = consumer()
  const config = `tsconfig.${resolution}.json`
  writeFileSync(
    join(dir, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2023',
        lib: ['ES2023', 'DOM'],
        module: resolution === 'bundler' ? 'ESNext' : 'NodeNext',
        moduleResolution: resolution,
        strict: true,
        exactOptionalPropertyTypes: true,
        noUncheckedIndexedAccess: true,
        verbatimModuleSyntax: true,
        // The package's own declarations are what is checked here.
        skipLibCheck: false,
        noEmit: true,
        types: ['node']
      },
      files: ['uses.ts']
    })
  )
  const run = spawnSync(join(SDK, 'node_modules/.bin/tsc'), ['-p', config], { cwd: dir, encoding: 'utf8' })
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
})

// A toolkit's own tests load the package with Node, which no bundler has rewritten.
test('plain Node imports both entries', { timeout: 180_000 }, () => {
  const script = "const sdk = await import('@molda/sdk'); const ui = await import('@molda/sdk/ui'); console.log(typeof sdk.parseManifest, ui.THEME_TOKENS.length > 0)"
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: consumer(), encoding: 'utf8' })
  expect(run.stderr).toBe('')
  expect(run.stdout.trim()).toBe('function true')
})
