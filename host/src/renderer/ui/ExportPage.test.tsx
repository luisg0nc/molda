import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { ExportItemView, ExportOffered, ExportRow, SavedStand, SavedView, SetView, UsualAnswer } from '../../shared/exports'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import { askOf, suggested } from './ExportItem'
import { ExportPage, type ExportPageProps } from './ExportPage'
import { ExportRunButton } from './ExportRunButton'

const words: ExportOffered = {
  id: 'words',
  name: 'Words',
  line: 'The words of the note in a file',
  fields: [
    { name: 'letters', label: 'Letters', type: 'enum', default: 'as-written', values: ['as-written', 'upper'] },
    { name: 'count', label: 'Count them', type: 'boolean', default: false },
    { name: 'copies', label: 'Copies', type: 'number', default: 2, integer: true, min: 1, max: 9 }
  ],
  advice: null,
  pieces: null,
  problem: null
}
const sheets: ExportOffered = { ...words, id: 'sheets', name: 'Sheets', fields: [], pieces: [{ id: 'a', name: 'Section a' }, { id: 'b', name: 'Section b' }] }
const saved = (over: Partial<SavedView> = {}): SavedView => ({
  id: 'S1', item: 'todo', export: 'words', name: 'Words', options: { letters: 'upper', count: false, copies: 2 }, pieces: 'all', keepUpToDate: false, from: 'from #12', lastBuild: 12, failed: null, files: ['note.txt'], notes: [], offers: [], problem: null, running: false, ...over
})
const foreign = (name: string): SavedView['offers'][number] => ({ file: `exports/todo/${name}`, name, why: 'foreign', says: `exports/todo/${name} was not written by MOLDA, or was changed since.`, seen: name })
const set = (over: Partial<SetView> = {}): SetView => ({
  id: 'example/exports/todo/12/words-0a1b2c3d', name: 'Words', item: 'todo', toolkit: 'example', export: 'words', build: 12, options: {}, pieces: [], files: ['note.txt'], verdict: 'Made 1.', madeAt: '2026-03-01T10:00:00.000Z', kept: false, gone: false, running: false, ...over
})
const detail = (over: Partial<ExportItemView> = {}): ExportItemView => ({ item: 'todo', toolkit: 'example', build: 12, exports: [words], first: 'words', saved: [], sets: [], ...over })
const stand = (over: Partial<SavedStand> = {}): SavedStand => ({ id: 'S1', running: false, lastBuild: 12, failed: null, problem: null, inTheWay: 0, written: true, ...over })
const row = (over: Partial<ExportRow> = {}): ExportRow => ({ item: 'todo', toolkit: 'example', build: 12, saved: [], ...over })
const item = (id: string): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note' }) as ItemState
const usual: UsualAnswer = { build: 12, usual: { export: 'words', name: 'Words', line: 'Best in capitals.', options: { letters: 'upper' } } }

const nothing = (): void => {}
const draw = (over: Partial<ExportPageProps> = {}): string =>
  renderToStaticMarkup(
    <ExportPage rows={[row()]} items={[item('todo'), item('lid')]} chosen="todo" detail={detail()} usual={{}} problem={null} said={null} busy={[]} reports={null} ran={null} all="*" onChoose={nothing} onSee={nothing} onMake={nothing} onSave={nothing} onUnsave={nothing} onKeepUpToDate={nothing} onRun={nothing} onReplace={nothing} onReplaceAll={nothing} onRemoveFile={nothing} onKeep={nothing} onRemove={nothing} onShow={nothing} onMap={nothing} onCloseReports={nothing} {...over} />
  )
/** The page with this under its table. */
const under = (over: Partial<ExportItemView> = {}, page: Partial<ExportPageProps> = {}): string => draw({ detail: detail(over), ...page })
const read = (html: string): string => plainText(html.replace(/<\/(p|h2|h3|h4|li|span|label|option|button|legend|summary|strong|th|td|dt|dd)>/g, ' ')).replace(/\s+/g, ' ')
const buttons = (html: string): Array<[name: string, attributes: string]> =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map((m) => [/aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? plainText(m[2]!), m[1]!])
const button = (html: string, name: string): string | undefined => buttons(html).find(([one]) => one === name)?.[1]
/** The table's row of an item. */
const tableRow = (html: string, id: string): string => new RegExp(`<tr data-item="${id}"[\\s\\S]*?</tr>`).exec(html)![0]
const fold = (html: string, id: string): string => new RegExp(`<details class="export-fold" data-fold="${id}"[^>]*>`).exec(html)![0]

describe("the Export page's table", () => {
  test('says when nothing can be exported, and nothing while it is not told yet', () => {
    expect(read(draw({ rows: [], chosen: null, detail: null }))).toContain('No item here has anything to export.')
    expect(read(draw({ rows: null, chosen: null, detail: null }))).not.toContain('No item here')
  })

  test('has a row for each item, with its kind, its good build and its saved exports counted by state', () => {
    const html = draw({ rows: [row({ saved: [stand({ lastBuild: 9 }), stand({ id: 'S2', inTheWay: 2 }), stand({ id: 'S3', lastBuild: 9 })] }), row({ item: 'lid', build: null })] })
    expect(read(tableRow(html, 'todo'))).toContain('todo Note #12 1 with a file in the way 2 behind')
    expect(tableRow(html, 'todo')).toContain('data-state="behind"')
    expect(read(tableRow(html, 'lid'))).toContain('lid Note none no saved export')
    expect(tableRow(html, 'todo')).toContain('aria-current="true"')
    expect(tableRow(html, 'lid')).not.toContain('aria-current')
  })

  test("says the usual export's name and the advice's line beside Make usual, before any press", () => {
    const html = draw({ usual: { todo: usual } })
    expect(read(tableRow(html, 'todo'))).toContain('Make usual Words Best in capitals.')
    expect(button(html, 'Make usual: Words from todo')).toBeDefined()
    expect(button(draw({ usual: { todo: usual }, busy: ['todo'] }), 'Make usual: Words from todo')).toContain('disabled')
  })

  test('while it is not told, or was told of another build, there is no Make usual yet', () => {
    for (const answers of [{}, { todo: { ...usual, build: 11 } }] as Array<Record<string, UsualAnswer>>) {
      const html = draw({ usual: answers })
      expect(read(tableRow(html, 'todo'))).toContain('Looking for the usual export')
      expect(html).not.toContain('Make usual:')
    }
  })

  test('with no usual export, or no good build, the row offers to open the item', () => {
    const html = draw({ rows: [row(), row({ item: 'lid', build: null })], usual: { todo: { build: 12, usual: null } } })
    expect(read(tableRow(html, 'todo'))).toContain('No usual export Open todo')
    expect(read(tableRow(html, 'lid'))).toContain('Nothing to make yet Open lid')
    expect(html).not.toContain('Make usual:')
    // Only a row with a build asks.
    expect(tableRow(html, 'todo')).toContain('data-asks')
    expect(tableRow(html, 'lid')).not.toContain('data-asks')
  })
})

describe('what holds for the whole project', () => {
  const both = (): string => draw({ rows: [row({ saved: [stand(), stand({ id: 'S2' })] }), row({ item: 'lid', saved: [stand({ id: 'S3', written: false })] })] })
  /** What stands at the foot, from its tag to the end of the page. */
  const foot = (html: string): string => html.slice(html.indexOf('<section class="export-whole"'))

  test('is once, at the foot of the page, and the item follows the table directly', () => {
    const html = both()
    expect(html).toMatch(/<\/table><section class="[^"]*\bexport-item\b[^"]*" aria-label="Exports of todo"/)
    expect(html.split('aria-label="The whole project"')).toHaveLength(2)
    expect(html.indexOf('aria-label="Exports of todo"')).toBeLessThan(html.indexOf('aria-label="The whole project"'))
  })

  test('is two sentences with no card and no heading: where things go', () => {
    const html = foot(both())
    expect(html).not.toContain('molda-tag')
    expect(html).not.toMatch(/<(h\d|dl)\b/)
    expect([...html.matchAll(/<p>(.*?)<\/p>/g)].map((m) => plainText(m[1]!))).toEqual([
      'For the whole project, Make writes a set under .molda/, hidden: the newest 3 of each are kept, and those you keep.',
      'Saved exports are written to exports/&lt;item&gt;/ under the same names each time, and a file MOLDA did not write is never written over unasked.'
    ])
  })

  test('has Show in folder and then Export all after them, both quiet', () => {
    const html = foot(both())
    expect(html.lastIndexOf('</p>')).toBeLessThan(html.indexOf('<button'))
    expect(buttons(html).map(([name]) => name)).toEqual(['Show in folder: the project&#x27;s exports/', 'Export all (3)'])
    for (const [, attributes] of buttons(html)) expect(attributes).toContain('molda-button-quiet')
  })

  test('with nothing written there is no folder to show', () => {
    expect(button(draw(), 'Show in folder: the project&#x27;s exports/')).toBeUndefined()
  })

  test('what was said and what went wrong are over the table', () => {
    const html = draw({ said: 'S1 is kept up to date.', problem: 'That set is gone.' })
    expect(html).toMatch(/role="status"[^>]*>S1 is kept up to date\./)
    expect(html).toMatch(/role="alert"[^>]*>That set is gone\./)
    expect(html.indexOf('That set is gone.')).toBeLessThan(html.indexOf('<table'))
  })

  test('the reports of "Export all" are here, and those of an item are in the item', () => {
    const reports = [{ item: 'todo', saved: 'S1', name: 'Words', ok: true, words: 'Made 1.' }]
    const whole = draw({ reports, ran: '*', rows: [row({ saved: [stand()] })] })
    expect(whole.indexOf('Made 1.')).toBeGreaterThan(whole.indexOf('aria-label="The whole project"'))
    const one = draw({ reports, ran: 'todo' })
    expect(one.indexOf('Made 1.')).toBeGreaterThan(one.indexOf('aria-label="Exports of todo"'))
    expect(one.split('Made 1.')).toHaveLength(2)
  })
})

describe('the item under the table', () => {
  test('is named, with its newest good build, and its one export with its line', () => {
    const html = draw()
    expect(read(html)).toContain('todo Note Newest good build: #12')
    expect(read(html)).toContain('Words The words of the note in a file')
    expect(read(html)).toContain('Make writes one set of #12 under .molda/example/exports/todo/')
    expect(read(under({ build: null }))).toContain('No good build yet: nothing can be exported.')
  })

  test('is only its name while it is not told, or another is', () => {
    for (const told of [null, detail({ item: 'lid' })]) {
      const html = draw({ detail: told })
      expect(html).toMatch(/aria-label="Exports of todo" aria-busy="true"/)
      expect(html).not.toContain('Newest good build')
    }
  })

  test('shows one export at a time, picked from all of them, and opens on the first it is told', () => {
    const html = under({ exports: [sheets, words], first: 'words' })
    expect(button(html, 'Words')).toContain('aria-pressed="true"')
    expect(button(html, 'Sheets')).toContain('aria-pressed="false"')
    expect(button(html, 'Make Words from todo')).toBeDefined()
    expect(button(html, 'Make Sheets from todo')).toBeUndefined()
  })

  test('draws an enum option as a select, a boolean as a toggle and a number as a number field, each at its default, in a fold that is closed', () => {
    const html = draw()
    expect(html).toMatch(/<label[^>]*><span>Letters<\/span><select[^>]*><option value="as-written" selected="">as-written<\/option><option value="upper">upper<\/option><\/select><\/label>/)
    expect(html).toMatch(/<label[^>]*><input type="checkbox" role="switch"[^>]*\/><span>Count them<\/span><\/label>/)
    expect(html).not.toMatch(/role="switch"[^>]*checked/)
    expect(html).toMatch(/<span>Copies<\/span><input[^>]*type="number"[^>]*min="1"[^>]*max="9"[^>]*step="1"[^>]*value="2"/)
    expect(fold(html, 'shape')).not.toContain('open')
    expect(read(html)).toContain('Options and pieces Letters: as-written, Count them: no, Copies: 2')
    expect(button(html, 'Save export Words of todo')).toBeDefined()
  })

  test('lists the pieces with a tick each, all ticked at first', () => {
    const html = under({ exports: [sheets], first: 'sheets' })
    const ticks = [...html.matchAll(/<label class="export-tick"><input type="checkbox"([^>]*)\/><span>(.*?)<\/span>/g)]
    expect(ticks.map((m) => [m[2], m[1]!.includes('checked')])).toEqual([['Section a', true], ['Section b', true]])
    expect(read(html)).toContain('all 2 pieces')
    expect(read(html)).toContain('Pieces: 2 of 2')
  })

  test('an export with nothing to choose says so', () => {
    expect(read(under({ exports: [{ ...words, fields: [] }] }))).toContain('No options and no pieces to choose.')
  })

  test('without a good build, "Make" and "Save export" take no press', () => {
    expect(button(under({ build: null }), 'Make Words from todo')).toContain('disabled')
  })

  test('shows what the toolkit advises, and offers what it suggests until that is saved', () => {
    const advised = { ...words, advice: { line: 'Best in capitals.', suggest: { letters: 'upper', count: false, copies: 2 } } }
    const html = under({ exports: [advised] })
    expect(read(html)).toContain('Best in capitals.')
    expect(button(html, 'Save this export: Words of todo')).toBeDefined()
    expect(suggested(advised, [saved()])).toBeNull()
    expect(suggested(advised, [saved({ pieces: ['a'] })])).toEqual(advised.advice.suggest)
    expect(button(under({ exports: [advised], saved: [saved()] }), 'Save this export: Words of todo')).toBeUndefined()
  })

  test('a saved export says what it is, how it stands and where its files are, with Keep up to date off', () => {
    const html = under({ saved: [saved({ from: 'from #11; #12 failed', lastBuild: 11, failed: 12 })] })
    const text = read(html)
    expect(text).toContain('S1 · Words from #11; #12 failed build failed since')
    expect(text).toContain('Letters: upper, Count them: no, Copies: 2')
    expect(text).toContain('exports/todo/note.txt')
    expect(button(html, 'Keep S1 up to date')).toContain('aria-pressed="false"')
    expect(button(under({ saved: [saved({ keepUpToDate: true })] }), 'Keep S1 up to date')).toContain('aria-pressed="true"')
    expect(button(html, 'Export (1)')).toBeDefined()
    expect(button(html, 'Forget S1')).toBeDefined()
    expect(button(html, 'Show in folder: exports/todo/')).toBeDefined()
    // With nothing wanting the person, the fold stays closed and its line counts them.
    expect(fold(html, 'saved')).not.toContain('open')
    expect(text).toContain('Saved exports (1) 1 build failed since')
  })

  test('many files, many pieces and many notes are each behind one line with their count', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const html = under({ saved: [saved({ files: names.map((one) => `${one}.txt`), pieces: names, notes: [{ says: '2 pieces of #12 are not in it', of: ['Section x', 'Section y'] }] })] })
    const text = read(html)
    expect(text).toContain('7 files in exports/todo/')
    expect(text).toContain('7 pieces')
    expect(html).toMatch(/<summary>2 pieces of #12 are not in it<\/summary>/)
  })

  test('says what its pieces miss and why it was refused', () => {
    const html = under({ saved: [saved({ notes: [{ says: '"b" is not in #12.' }], problem: 'None of its pieces is in #12.' })] })
    expect(read(html)).toContain('&quot;b&quot; is not in #12.')
    expect(html).toMatch(/role="alert"[^>]*>None of its pieces is in #12\./)
    expect(fold(html, 'saved')).toContain('open')
  })

  test('for one file refused as foreign it keeps the words of the refusal, and offers Replace it and Remove it', () => {
    const html = under({ saved: [saved({ problem: 'exports/todo/note.txt was not written by MOLDA.', offers: [foreign('note.txt')] })] })
    expect(html).toMatch(/role="alert"[^>]*>exports\/todo\/note\.txt was not written by MOLDA\./)
    expect(button(html, 'Replace it: exports/todo/note.txt')).toBeDefined()
    expect(button(html, 'Remove it: exports/todo/note.txt')).toBeDefined()
    expect(html).not.toContain('Replace all (')
    expect(fold(html, 'saved')).toContain('open')
  })

  test('for several it says so once, lists one line a file, and offers Replace all', () => {
    const html = under({ saved: [saved({ problem: 'exports/todo/a.txt and exports/todo/b.txt were not written by MOLDA.', offers: [foreign('a.txt'), foreign('b.txt')] })] })
    expect(html).toMatch(/role="alert"[^>]*>2 files in exports\/todo\/ were not written by MOLDA/)
    expect(html).not.toContain('a.txt and exports/todo/b.txt')
    expect(html).toMatch(/<span class="export-offer-file num selectable">a\.txt<\/span>/)
    expect(button(html, 'Replace all (2): S1')).toBeDefined()
    expect(button(html, 'Replace it: exports/todo/b.txt')).toBeDefined()
  })

  test('for the file of a piece that left it offers Remove it alone: there is nothing to put in its place', () => {
    const html = under({ saved: [saved({ offers: [{ file: 'exports/todo/b.txt', name: 'b.txt', why: 'left', says: 'b.txt is from #12: #14 did not make it', seen: 'x' }] })] })
    expect(read(html)).toContain('b.txt is from #12: #14 did not make it')
    expect(button(html, 'Remove it: exports/todo/b.txt')).toBeDefined()
    expect(button(html, 'Replace it: exports/todo/b.txt')).toBeUndefined()
  })

  test('each set has its build, its files, "Show in folder", "Keep" and "Remove"', () => {
    const html = under({ sets: [set(), set({ id: 'k', build: 3, kept: true }), set({ id: 'g', build: 2, gone: true }), set({ id: 'r', build: 1, running: true })] })
    const text = read(html)
    expect(text).toContain('Sets (4) newest #12, 1 kept')
    expect(text).toContain('#12 · Words')
    expect(text).toContain('note.txt Made 1.')
    expect(text).toContain('Kept: never pruned')
    expect(text).toContain('Its folder is gone. It goes when the next set is made.')
    expect(button(html, 'Keep Words of #12')).toContain('aria-pressed="false"')
    expect(button(html, 'Keep Words of #3')).toContain('aria-pressed="true"')
    expect(button(html, 'Show in folder: Words of #12')).toBeDefined()
    expect(button(html, 'Show in folder: Words of #2')).toContain('disabled')
    expect(button(html, 'Remove Words of #1')).toContain('disabled')
    expect(fold(html, 'sets')).not.toContain('open')
  })

  test("a long set's files and verdict are folded", () => {
    const verdict = 'Made all of it. '.repeat(12)
    const html = under({ sets: [set({ files: ['a.txt', 'b.txt'], verdict })] })
    expect(html).toContain('<summary>2 files</summary>')
    expect(html).toContain(`<summary>${verdict.slice(0, 70)}…</summary>`)
  })

  test('two sets of one build are told apart by their options and their pieces', () => {
    const html = under({ sets: [set({ id: 'a', options: { letters: 'upper', count: false } }), set({ id: 'b', options: { letters: 'as-written', count: true }, pieces: ['a', 'c'] })] })
    expect(read(html)).toContain('Letters: upper, Count them: no')
    expect(read(html)).toContain('Letters: as-written, Count them: yes. Pieces: a, c')
  })
})

describe('what is asked from the fields and the ticks', () => {
  test('numbers as numbers, and all ticked as "all"', () => {
    expect(askOf(words, { letters: 'upper', count: true, copies: '4' }, new Set())).toEqual({ options: { letters: 'upper', count: true, copies: 4 }, pieces: 'all', made: undefined })
    expect(askOf(sheets, {}, new Set())).toEqual({ options: {}, pieces: 'all', made: ['a', 'b'] })
    expect(askOf(sheets, {}, new Set(['a']))).toEqual({ options: {}, pieces: ['b'], made: ['b'] })
  })

  test('a number field left empty is its default', () => {
    expect(askOf(words, { copies: '' }, new Set()).options).toEqual({ letters: 'as-written', count: false, copies: 2 })
  })
})

describe('the button that runs what is saved', () => {
  const buttonOf = (over: Partial<Parameters<typeof ExportRunButton>[0]> = {}): string =>
    renderToStaticMarkup(<ExportRunButton item={null} count={3} busy={false} reports={null} onRun={nothing} onClose={nothing} {...over} />)

  test("on the Map says how many it will make; on an item it is Export, with the count on the Export page", () => {
    expect(read(buttonOf())).toContain('Export all (3)')
    expect(button(buttonOf({ item: 'todo', count: 2 }), 'Export')).toBeDefined()
    expect(button(buttonOf({ item: 'todo', count: 2, counted: true }), 'Export (2)')).toBeDefined()
  })

  test('with nothing saved there is no button', () => {
    expect(buttonOf({ count: 0 })).toBe('')
  })

  test('reports each, in the shorter words where there are any', () => {
    const html = buttonOf({ reports: [{ item: 'todo', saved: 'S1', name: 'Words', ok: true, words: 'Made 1.' }, { item: 'lid', saved: 'S2', name: 'Words', ok: false, words: 'a and b and c', brief: '3 files are in the way.' }] })
    expect(html).toContain('role="status"')
    expect(read(html)).toContain('todo, Words: Made 1.')
    expect(read(html)).toContain('lid, Words: 3 files are in the way.')
    expect(html).toMatch(/<li data-ok="false"/)
  })
})
