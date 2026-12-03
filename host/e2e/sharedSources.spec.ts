// Files a kind shares across its items, in the real app, with the example toolkit (`pnpm build` first), whose notes are
// all built from the project's `common/footer.md`. No agent runs, and the window is never shown.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { calls, openFolder } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }
const FOOTER = 'common/footer.md'

interface Recorded {
  number: number
  status: string
  sources: Record<string, string>
  shared?: Record<string, string>
  changed?: string[]
  changedShared?: string[]
  cause?: { by: string }
}

/** A project with two notes, `a` and `b`, and a footer they share. */
function projectOfTwoNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  mkdirSync(join(dir, 'common'))
  writeFileSync(join(dir, FOOTER), 'First footer.\n')
  const items = ['a', 'b'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links: [] }))
  return dir
}

/** The records of an item's builds on disk, oldest first. */
function records(dir: string, id: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${id}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}

test('a change to a shared file builds both items that share it, each from the file as it then was', async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await openFolder(page, dir)
    const call = await calls(app, page)
    for (const id of ['a', 'b']) await expect.poll(() => records(dir, id).map((one) => one.number)).toEqual([1])
    for (const id of ['a', 'b']) expect(records(dir, id)[0]).toMatchObject({ status: 'ok', shared: { [FOOTER]: expect.stringMatching(/^[0-9a-f]{64}$/) } })
    const first = records(dir, 'a')[0].shared![FOOTER]

    writeFileSync(join(dir, FOOTER), 'Second footer.\n')

    for (const id of ['a', 'b']) {
      await expect.poll(() => records(dir, id).map((one) => one.number)).toEqual([1, 2])
      const [, second] = records(dir, id)
      expect(second).toMatchObject({ status: 'ok', cause: { by: 'outside' }, changed: [], changedShared: [FOOTER] })
      expect(second.shared![FOOTER]).not.toBe(first)
      // Its sources are the item's own alone.
      expect(Object.keys(second.sources)).toEqual(['note.md'])
    }
    // Each built from the new file: the note built has it at its end.
    for (const id of ['a', 'b']) expect(readFileSync(join(dir, '.molda', 'example', 'builds', id, '2', 'note.md'), 'utf8')).toBe(`# ${id}\nmilk\n\nSecond footer.\n`)
    const built = async (id: string): Promise<string | undefined> => (await call('build_sources', { item: id, build: 2 })).content[0].text
    expect(await built('a')).toBe(`The sources of a #2:\n- note.md\n\nShared files, by their paths from the project folder:\n- ${FOOTER}`)
    expect((await call('build_sources', { item: 'b', build: 2, path: FOOTER, shared: true })).content[0].text).toBe('Second footer.\n')
    // The first one is in the history still.
    expect((await call('build_sources', { item: 'b', build: 1, path: FOOTER, shared: true })).content[0].text).toBe('First footer.\n')
    // A file that matches nothing the kind shares starts nothing.
    writeFileSync(join(dir, 'common', 'notes.txt'), 'not shared')
    await page.waitForTimeout(1200)
    expect(records(dir, 'a')).toHaveLength(2)
    expect(records(dir, 'b')).toHaveLength(2)
  } finally {
    await app.close()
  }
})
