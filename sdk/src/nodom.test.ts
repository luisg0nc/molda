// `@molda/sdk` is read by a toolkit's main side and by plain Node, which have no window: what the package's root
// export reaches must type-check with neither the DOM's types nor three.js's. The UI side is `@molda/sdk/ui`.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, test } from 'vitest'

const SDK = resolve(__dirname, '..')
const manifest = JSON.parse(readFileSync(join(SDK, 'package.json'), 'utf8')) as { exports: Record<string, string> }
const scratch = mkdtempSync(join(tmpdir(), 'molda-sdk-nodom-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** Type-checks these files with no types but what they ask for, and says which files that took. */
function typeCheck(name: string, files: string[]) {
  const config = join(scratch, `tsconfig.${name}.json`)
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2023',
        lib: ['ES2023'],
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        isolatedModules: true,
        verbatimModuleSyntax: true,
        skipLibCheck: true,
        noEmit: true,
        types: []
      },
      files
    })
  )
  return spawnSync(join(SDK, 'node_modules/.bin/tsc'), ['-p', config, '--listFiles'], { encoding: 'utf8' })
}

test('the root export type-checks without the DOM, and reaches neither it nor three.js', { timeout: 60_000 }, () => {
  const run = typeCheck('root', [join(SDK, manifest.exports['.'])])
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
  expect(run.stdout).toContain('/src/common.ts')
  expect(run.stdout).not.toMatch(/lib\.dom|@types\/three|\/src\/ui\.ts/)
})

test("the brief's types, a ref's features and a check's build come from the root export, with no DOM", { timeout: 60_000 }, () => {
  const uses = join(scratch, 'brief.ts')
  writeFileSync(uses, `import type { BriefEntry, CheckBuild, Feature, Verdict } from '${join(SDK, 'src/index')}'\nexport type All = [BriefEntry, CheckBuild, Feature, Verdict]\n`)
  const run = typeCheck('brief', [join(SDK, manifest.exports['.']), uses])
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
  expect(run.stdout).not.toMatch(/lib\.dom|@types\/three|\/src\/ui\.ts/)
})

test("scene controls, a shelf entry and a picture come from the root export, with no DOM", { timeout: 60_000 }, () => {
  const uses = join(scratch, 'stage7.ts')
  writeFileSync(uses, `import { NO_CONTROLS, type Picture, type Plane, type SceneControls, type ShelfEntry } from '${join(SDK, 'src/index')}'\nexport type All = [Picture, Plane, SceneControls, ShelfEntry]\nexport const none: Readonly<SceneControls> = NO_CONTROLS\n`)
  const run = typeCheck('stage7', [join(SDK, manifest.exports['.']), uses])
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
  expect(run.stdout).not.toMatch(/lib\.dom|@types\/three|\/src\/ui\.ts/)
})

test("a legend and what an item reads come from the root export, with no DOM", { timeout: 60_000 }, () => {
  const uses = join(scratch, 'stage7b.ts')
  writeFileSync(uses, `import type { Legend, Reads } from '${join(SDK, 'src/index')}'\nexport type All = [Legend, Reads]\n`)
  const run = typeCheck('stage7b', [join(SDK, manifest.exports['.']), uses])
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
  expect(run.stdout).not.toMatch(/lib\.dom|@types\/three|\/src\/ui\.ts/)
})

test('what both sides are handed, in common.ts, needs neither the DOM nor Node', { timeout: 60_000 }, () => {
  const uses = join(scratch, 'uses.ts')
  writeFileSync(uses, `import type { ItemInfo, ProjectRef } from '${join(SDK, 'src/common')}'\nexport type Both = [ItemInfo, ProjectRef]\n`)
  const run = typeCheck('common', [join(SDK, 'src/common.ts'), uses])
  expect(run.stdout.split('\n').filter((line) => line.includes('error TS'))).toEqual([])
  expect(run.status).toBe(0)
  expect(run.stdout).not.toMatch(/lib\.dom|@types\/node|\/src\/main\.ts/)
})

test('the UI side is an export of its own', () => {
  expect(manifest.exports).toEqual({ '.': './src/index.ts', './ui': './src/ui.ts' })
})
