import type { EntryScope } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import { drive, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { cut, WordsLine, type WordsLineProps } from './WordsLine'

const PROJECT: EntryScope = { on: 'project' }
const entry = (n: number, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'words', scope: PROJECT, text: `words ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...over })
const props = (over: Partial<WordsLineProps> = {}): WordsLineProps => ({ projectId: 'p1', entries: [], refusal: null, onBrief: () => {}, onWaiting: () => {}, onSay: () => {}, ...over })
const draw = (over: Partial<WordsLineProps> = {}): string => renderToStaticMarkup(<WordsLine {...props(over)} />)
const read = (html: string): string => plainText(html.replace(/<\/(h3|p|span|button|option)>/g, ' ')).replace(/\s+/g, ' ').trim()

const check = { test: 'lines-up' as const, a: 'a/slot', b: 'b/tab', mm: 0.3 }
const asked = entry(2, { kind: 'question', question: { options: ['Yes', 'No'], multi: false, state: 'open' } })
const failing = entry(3, { kind: 'requirement', check, verdict: { state: 'failing', words: 'Failing', checkedAt: '' } })
const all = [entry(1), asked, failing, entry(4, { kind: 'requirement', check })]

afterEach(() => vi.unstubAllGlobals())

describe('the line of the project’s words at the head of the Map', () => {
  test("shows the newest of the project's own words, and no other's", () => {
    const html = draw({ entries: [entry(1), entry(2), entry(3, { scope: { on: 'item', item: 'a' } }), entry(4, { kind: 'decision' })] })
    expect(read(html)).toContain('Your words, for the whole project')
    expect(read(html)).toContain('words 2')
    expect(read(html)).not.toContain('words 1')
    expect(read(html)).not.toContain('words 3')
  })

  test('has no button that folds it or opens it, and no form', () => {
    for (const html of [draw({ entries: all }), draw()]) {
      expect(html).not.toMatch(/aria-expanded|map-words-fold|data-folded/)
      expect(html).not.toMatch(/<form|<textarea|<select/)
    }
  })

  test('has the words, the count, what waits, fails or is not checked, and the way to the Brief', () => {
    const words = read(draw({ entries: all }))
    for (const part of ['words 1', '4 entries', '1 waiting for you', '1 failing', '1 not checked', 'Open the Brief']) expect(words).toContain(part)
    // The button says what waits, so no chip says it beside it.
    expect(words).not.toContain('question open')
    expect(read(draw({ entries: [entry(1)] }))).toContain('1 entry')
    expect(read(draw({ entries: [entry(1)] }))).not.toMatch(/waiting|failing|not checked/)
  })

  test('counts all the entries of the brief, in the link that leads to its page', () => {
    expect(read(draw({ entries: [entry(1), entry(2, { kind: 'decision' }), entry(3, { scope: { on: 'item', item: 'a' } })] }))).toContain('3 entries')
  })

  test('has chips whose words stand apart from their counts, so that a narrow line can show the count alone', () => {
    const html = draw({ entries: all })
    for (const [tone, what] of [['fail', 'failing'], ['none', 'not checked']]) {
      expect(html).toContain(`<span class="molda-chip" data-tone="${tone}" title="1 ${what}"><span>1<span class="map-words-what"> ${what}</span></span></span>`)
    }
  })

  test('has a button for what waits, first after the words; none with nothing waiting', () => {
    const html = draw({ entries: all })
    expect(html).toMatch(/<\/p><button type="button" class="molda-button molda-button-accent map-words-waiting">1 waiting for you<\/button><div class="map-words-brief">/)
    expect(draw({ entries: [entry(1)] })).not.toContain('waiting for you')
    const more = [...all, entry(5, { kind: 'question', question: { options: ['Yes', 'No'], multi: false, state: 'open' } })]
    expect(read(draw({ entries: more }))).toContain('2 waiting for you')
    const onWaiting = vi.fn()
    const onBrief = vi.fn()
    drive(WordsLine, props({ entries: all, onWaiting, onBrief }), [(tree) => find(tree, (one) => one.props.className === 'map-words-waiting').props.onClick()])
    expect(onWaiting).toHaveBeenCalledOnce()
    expect(onBrief).not.toHaveBeenCalled()
  })

  test('leads to the Brief page from the count and from the button', () => {
    const onBrief = vi.fn()
    drive(WordsLine, props({ onBrief }), [
      (tree) => find(tree, (one) => one.props.className === 'map-words-count').props.onFollow(),
      (tree) => find(tree, (one) => one.props.className === 'map-words-open').props.onClick()
    ])
    expect(onBrief).toHaveBeenCalledTimes(2)
  })

  test('cuts long words at 280 characters, and never a character in two', () => {
    expect(cut('x'.repeat(280))).toBe('x'.repeat(280))
    expect(cut('x'.repeat(281))).toBe(`${'x'.repeat(280)}…`)
    expect(cut(`${'x'.repeat(279)}🔧🔧`)).toBe(`${'x'.repeat(279)}🔧…`)
    expect(draw({ entries: [entry(1, { text: 'y'.repeat(600) })] })).not.toContain('y'.repeat(281))
  })

  test('with no words says to say what is being made, and the sentence is the press that does it', () => {
    const entries = [entry(1, { kind: 'decision' })]
    expect(draw({ entries })).toContain('<p class="map-words-ask"><button type="button" class="map-words-say">Say what you are making</button></p>')
    const onSay = vi.fn()
    const onBrief = vi.fn()
    drive(WordsLine, props({ entries, onSay, onBrief }), [(tree) => find(tree, (one) => one.props.className === 'map-words-say').props.onClick()])
    expect(onSay).toHaveBeenCalledOnce()
    expect(onBrief).not.toHaveBeenCalled()
  })

  test('with words has no such press', () => {
    expect(draw({ entries: [entry(1)] })).not.toMatch(/map-words-say|Say what you are making/)
  })

  test('of a brief that is not written has nothing to press: the sentence stands as text', () => {
    const html = draw({ refusal: 'The brief is of a newer MOLDA.' })
    expect(html).toContain('<p class="map-words-ask">Say what you are making</p>')
    expect(html).not.toContain('map-words-say')
  })

  test('of a brief that is not written says why', () => {
    expect(read(draw({ refusal: 'The brief is of a newer MOLDA.' }))).toContain('The brief is of a newer MOLDA.')
  })
})

describe('a drop on the line', () => {
  const MIB = 1024 * 1024
  const file = (name: string, size: number): File => ({ name, size }) as File

  /** The line, with these files dropped on it, and what was asked of the window and of main. */
  const drop = async (files: File[], yes = true) => {
    const confirm = vi.fn(() => yes)
    const addReferences = vi.fn(async () => [])
    vi.stubGlobal('window', { confirm, molda: { files: { pathOf: (f: File) => `/dropped/${f.name}` }, brief: { addReferences } } })
    const prevented = vi.fn()
    drive(WordsLine, props(), [
      (tree) => find(tree, (one) => typeof one.props.onDrop === 'function').props.onDrop({ preventDefault: prevented, dataTransfer: { types: ['Files'], files } })
    ])
    await Promise.resolve()
    expect(prevented).toHaveBeenCalled()
    return { confirm, addReferences }
  }

  test('of a PDF of 2 MiB adds it to the project with no question', async () => {
    const { confirm, addReferences } = await drop([file('small.pdf', 2 * MIB)])
    expect(confirm).not.toHaveBeenCalled()
    expect(addReferences).toHaveBeenCalledWith('p1', PROJECT, ['/dropped/small.pdf'])
  })

  test('of a PDF of 24 MiB asks first, and adds it after a yes', async () => {
    const { confirm, addReferences } = await drop([file('large.pdf', 24 * MIB)])
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('large.pdf is 24 MB'))
    expect(addReferences).toHaveBeenCalledWith('p1', PROJECT, ['/dropped/large.pdf'])
  })

  test('and adds nothing after a no', async () => {
    const { addReferences } = await drop([file('large.pdf', 24 * MIB)], false)
    expect(addReferences).not.toHaveBeenCalled()
  })

  test('is taken when it carries files, and no other drag is', () => {
    const over = (types: string[]): boolean => {
      const prevented = vi.fn()
      drive(WordsLine, props(), [(tree) => find(tree, (one) => typeof one.props.onDragOver === 'function').props.onDragOver({ preventDefault: prevented, dataTransfer: { types } })])
      return prevented.mock.calls.length > 0
    }
    expect(over(['Files'])).toBe(true)
    expect(over(['text/plain'])).toBe(false)
  })
})
