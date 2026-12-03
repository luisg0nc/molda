// An old workspace of the standalone torno, opened in the app and taken: the fixture of the toolkit, on its stand-in
// engine. What was brought over is there, nothing of the folder has changed, and a requirement on a face of an old
// build is never measured, though a good build is there. No Python runs, and never the real claude.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { calls, needsToolkits, openFolder, tree } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const TORNO = resolve(__dirname, '../../toolkits/torno/test')
const UNNAMED = 'Not checked: bracket/placeholder/F0 was named before this folder came into MOLDA: name it again'

/** Every file of the folder with the hash of its bytes, MOLDA's own two aside. */
const hashed = (dir: string): string[] =>
  tree(dir)
    .filter((path) => path !== 'molda.json' && path !== '.molda' && !path.startsWith('.molda/') && statSync(join(dir, path)).isFile())
    .map((path) => `${path} ${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}`)

/** A file of `.molda/`; null while it is not there. */
const kept = (dir: string, name: string) => (existsSync(join(dir, '.molda', name)) ? JSON.parse(readFileSync(join(dir, '.molda', name), 'utf8')) : null)

const records = (dir: string): Array<{ status: string; shared?: Record<string, string>; data?: { overrides?: Record<string, { value: unknown }> } }> => {
  const file = join(dir, '.molda', 'builds', 'bracket.jsonl')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
}

test('a torno workspace opens as a project in place, and an old face is never measured', async () => {
  const dir = tempProject('workspace')
  cpSync(join(TORNO, 'fixtures', 'workspace'), dir, { recursive: true })
  // The scan the workspace had is of a file that is there.
  const source = join(tempFolder('scans-source'), 'shelf-edge.stl')
  writeFileSync(source, 'solid shelf')
  const scans = join(dir, 'bracket', '.torno', 'scans.json')
  writeFileSync(scans, readFileSync(scans, 'utf8').replace('/scans/shelf-edge.ply', source))
  const files = hashed(dir)
  const { app, page } = await launch({ env: { MOLDA_TORNO_KERNEL: join(TORNO, 'fake-kernel.mjs') } })
  try {
    await openFolder(page, dir)
    const offer = page.getByRole('region', { name: 'A folder a toolkit knows' })
    await expect(offer).toContainText('torno knows this folder: A torno workspace of 1 part')
    await expect(offer).toContainText('My_Thing is not a name an item can have')
    await expect(offer).toContainText('two has a.py and b.py, and none is two.py')
    await offer.getByRole('button', { name: 'Make them items', exact: true }).click()
    await expect(offer).toHaveCount(0)

    await expect(page.locator('.notice-text', { hasText: 'torno brought this folder in.' })).toContainText('1 size torno only showed was not brought: measure it again.')
    await expect.poll(() => kept(dir, 'marks.json')?.marks).toMatchObject([
      { item: 'bracket', by: 'person', adopted: 'torno', anchor: { ref: null, point: [4, -6, 10] } },
      { item: 'bracket', by: 'agent', adopted: 'torno', anchor: { ref: null, point: [10, 0, 0] } }
    ])
    await expect.poll(() => kept(dir, 'brief.json')?.entries).toMatchObject([
      { kind: 'words', by: 'person', adopted: 'torno' },
      { kind: 'requirement', by: 'person', adopted: 'torno', unnamed: 'bracket/placeholder/F0' }
    ])
    // The part is built, in the end with the value the workspace tried.
    await expect.poll(() => records(dir).filter((one) => one.status === 'ok').at(-1)?.data?.overrides?.wall?.value, { timeout: 30_000 }).toBe(2.4)

    // Checked with that build there, and again when asked: it is not measured on it.
    await page.evaluate(() => window.molda.brief.checkAgain(window.__moldaTest!.state().project!.id))
    const requirement = kept(dir, 'brief.json').entries[1]
    await expect.poll(() => kept(dir, 'brief-state.json')?.verdicts[requirement.id]).toMatchObject({ state: 'unchecked', words: UNNAMED })
    expect(kept(dir, 'brief-state.json').verdicts[requirement.id].last).toBeUndefined()
    expect(kept(dir, 'brief.json').entries[1].of).toBeUndefined()
    // No shown size was made of the old one.
    expect(existsSync(join(dir, '.molda', 'torno', 'dimensions', 'bracket.json'))).toBe(false)
    expect(kept(dir, 'torno/workspace/scans.json').scans).toMatchObject([{ item: 'bracket-s1', scale: 1 }])
    expect(hashed(dir)).toEqual(files)

    // The adoption's notice tells of the kept scan, and the part's page has no panel of meshes.
    await expect(page.locator('.notice-text', { hasText: 'torno brought this folder in.' })).toContainText('1 scan is not an item yet: ask Claude to bring it in (torno_scans lists it), then place it.')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'bracket' }).click()
    await expect(page.getByRole('region', { name: 'Item bracket' }).getByRole('region', { name: 'Meshes', exact: true })).toHaveCount(0)
    // torno_scans lists it with what it is made with, and item_new makes it, as the agent does.
    const call = await calls(app, page)
    const told = (await call('torno_scans', {})).content[0]!.text!
    expect(told).toContain('Kept from the old workspace, not items yet.')
    expect(told).toContain(`- bracket-s1 (shelf edge, of bracket): input {"source":${JSON.stringify(source)},"unit":"m","up":"y"}`)
    expect((await call('item_new', { toolkit: 'torno', kind: 'scan', id: 'bracket-s1', input: { source, unit: 'm', up: 'y' } })).isError).toBeFalsy()
    await expect.poll(() => kept(dir, 'torno/scans/bracket-s1/read.json')).toMatchObject({ unit: 'm', up: 'y', source: { path: join(dir, 'bracket-s1', 'shelf-edge.stl') } })
    expect((await call('torno_scans', {})).content[0]!.text).not.toContain('Kept from the old workspace')

    // What the parts share is of no item's folder: a change of it builds the part again, once.
    const common = () => records(dir).at(-1)?.shared?.['common/parts/m3_insert/part.py']
    const before = { records: records(dir).length, common: common() }
    expect(before.common).toMatch(/^[0-9a-f]{64}$/)
    writeFileSync(join(dir, 'common', 'parts', 'm3_insert', 'part.py'), 'SIZE = 4\n')
    await expect.poll(() => records(dir).length, { timeout: 30_000 }).toBe(before.records + 1)
    expect(records(dir).at(-1)?.status).toBe('ok')
    expect(common()).not.toBe(before.common)
    // Several looks later there is no further build.
    await page.waitForTimeout(3500)
    expect(records(dir)).toHaveLength(before.records + 1)
  } finally {
    await app.close()
  }
})
