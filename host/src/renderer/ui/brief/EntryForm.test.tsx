import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { drive, elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { ADD_WORDS, AddEntry, checkOf, EntryForm, type EntryFormProps, KIND_LINES } from './EntryForm'

const LINK = { id: 'a-b', a: 'a', b: 'b' }
const A = { on: 'item' as const, item: 'a' }
const AB = { on: 'link' as const, link: 'a-b' }
const ABOUT = [
  { scope: A, label: 'a' },
  { scope: AB, label: 'a sits in b' }
]
type Tree = Parameters<typeof find>[0]
const options = (html: string): string[] => [...html.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => m[1]!)
const radios = (html: string): string[] => [...html.matchAll(/<input[^>]*type="radio"[^>]*value="([^"]*)"/g)].map((m) => m[1]!)
const field = (name: string) => (tree: Tree) => find(tree, (one) => one.props['aria-label'] === name)
const type = (name: string, value: string) => (tree: Tree) => field(name)(tree).props.onChange({ target: { value } })
const kind = (value: string) => (tree: Tree) => find(tree, (one) => one.props.type === 'radio' && one.props.value === value).props.onChange()
/** The select that has these among its words: the one with no name of its own is found by what it offers. */
const select = (offers: string) => (tree: Tree) => find(tree, (one) => one.type === 'select' && elements(one).some((option) => option.type === 'option' && option.props.children === offers))
const test_ = (value: string) => (tree: Tree) => select('Not checked by the app')(tree).props.onChange({ target: { value } })
const submit = (tree: Tree) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: () => {} })
const key = (name: string, over: object = {}) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, defaultPrevented: false, nativeEvent: { isComposing: false }, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...over })
const press = (e: ReturnType<typeof key>) => (tree: Tree) => find(tree, (one) => one.type === 'form').props.onKeyDown(e)
const draw = (over: Partial<EntryFormProps> = {}): string => renderToStaticMarkup(<EntryForm scope={A} onAdd={() => {}} {...over} />)

afterEach(() => vi.unstubAllGlobals())

describe('a new entry of the person’s', () => {
  test('names each kind of theirs with a line of what it is, a requirement chosen, and a reference where files are taken', () => {
    expect(radios(draw())).toEqual(['words', 'requirement', 'decision'])
    const html = draw({ onFiles: () => {} })
    expect(radios(html)).toEqual(['words', 'requirement', 'decision', 'reference'])
    for (const line of Object.values(KIND_LINES)) expect(plainText(html)).toContain(line)
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="requirement"|<input[^>]*value="requirement"[^>]*checked=""/)
    expect(html).toMatch(/<textarea[^>]*aria-label="The entry’s text"/)
    // Nothing written: nothing to add.
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Add requirement<\/button>/)
  })

  test('is added with its kind, its scope and its words, and the form is left', async () => {
    const onAdd = vi.fn(async () => {})
    const onClose = vi.fn()
    drive(EntryForm, { scope: A, onAdd, onClose }, [kind('decision'), type('The entry’s text', ' Two of them '), submit, submit])
    await Promise.resolve()
    await Promise.resolve()
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ kind: 'decision', scope: A, text: 'Two of them' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('is added with Ctrl+Enter, and the form is left with Esc, which nothing outside it hears', () => {
    const onAdd = vi.fn()
    const onClose = vi.fn()
    const send = key('Enter', { ctrlKey: true })
    const leave = key('Escape')
    drive(EntryForm, { scope: A, onAdd, onClose }, [type('The entry’s text', 'Two of them'), press(send), press(leave)])
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ kind: 'requirement', scope: A, text: 'Two of them' })
    expect(send.preventDefault).toHaveBeenCalled()
    expect(leave.stopPropagation).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('is about what is chosen, where there is a choice', () => {
    const onAdd = vi.fn()
    expect(options(draw({ about: ABOUT, links: [LINK] }))).toEqual(['a', 'a sits in b'])
    expect(options(draw({ about: ABOUT.slice(0, 1) }))).toEqual([])
    drive(EntryForm, { scope: A, about: ABOUT, links: [LINK], onAdd }, [(tree) => select('a sits in b')(tree).props.onChange({ target: { value: '1' } }), type('The entry’s text', 'They meet'), submit])
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ kind: 'requirement', scope: AB, text: 'They meet' })
  })

  test('offers a test for a requirement on a link, and nowhere else', () => {
    const tests = (scope: typeof A | typeof AB, chosen: string): boolean => {
      let there = false
      drive(EntryForm, { scope, links: [LINK], onAdd: () => {} }, [kind(chosen), (tree) => void (there = elements(tree).some((one) => one.type === 'option' && one.props.children === 'Not checked by the app'))])
      return there
    }
    expect(tests(AB, 'requirement')).toBe(true)
    expect(tests(AB, 'decision')).toBe(false)
    expect(tests(A, 'requirement')).toBe(false)
  })

  test('on a link may carry a check of a ref of each of its items', async () => {
    const onAdd = vi.fn(async () => {})
    drive(EntryForm, { scope: AB, links: [LINK], onAdd }, [
      type('The entry’s text', 'The slot takes the tab'),
      test_('lines-up'),
      type('Ref of a', 'a/slot'),
      type('Ref of b', 'b/tab'),
      submit
    ])
    await Promise.resolve()
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ kind: 'requirement', scope: AB, text: 'The slot takes the tab', check: { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0.3 } })
  })

  test('keeps what was typed when the check is not one, and says why', () => {
    const onAdd = vi.fn()
    const html = drive(EntryForm, { scope: AB, links: [LINK], onAdd }, [type('The entry’s text', 'Room between them'), test_('clearance'), submit])
    expect(onAdd).not.toHaveBeenCalled()
    expect(html).toContain('A clearance needs its distance in mm.')
    expect(html).toContain('Room between them')
  })

  test('that is a reference is the files chosen, with no words to write', async () => {
    const onFiles = vi.fn(async () => {})
    const onAdd = vi.fn()
    const files = [{ name: 'side.png', size: 100 }] as File[]
    vi.stubGlobal('window', { confirm: () => true })
    const html = drive(EntryForm, { scope: A, onAdd, onFiles }, [
      kind('reference'),
      (tree) => find(tree, (one) => one.props.type === 'file').props.onChange({ target: { files } }),
      submit
    ])
    await Promise.resolve()
    expect(html).not.toContain('<textarea')
    expect(onFiles).toHaveBeenCalledExactlyOnceWith(A, files)
    expect(onAdd).not.toHaveBeenCalled()
  })
})

describe('the button that adds an entry', () => {
  test('opens the form in its place, which Cancel puts away', () => {
    const closed = renderToStaticMarkup(<AddEntry scope={A} onAdd={() => {}} />)
    expect(plainText(closed)).toContain(ADD_WORDS)
    expect(closed).not.toContain('<form')
    const open = drive(AddEntry, { scope: A, onAdd: () => {} }, [(tree) => find(tree, (one) => one.props.className === 'entry-add').props.onClick()])
    expect(open).toContain('<form')
    expect(open).toContain('>Cancel</button>')
  })

  test('may stand open from the start at a kind, with the focus in its text', () => {
    const html = renderToStaticMarkup(<AddEntry scope={A} onAdd={() => {}} startAt="words" />)
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="words"|<input[^>]*value="words"[^>]*checked=""/)
    expect(html).toMatch(/<textarea[^>]*autofocus=""/)
    expect(html).not.toMatch(/<input[^>]*autofocus=""/)
    expect(html).toContain('>Add your words</button>')
  })

  test('opened again after that, opens as it always does', () => {
    const html = drive(AddEntry, { scope: A, onAdd: () => {}, startAt: 'words' }, [
      (tree) => find(tree, (one) => one.type === EntryForm).props.onClose(),
      (tree) => find(tree, (one) => one.props.className === 'entry-add').props.onClick(),
      (tree) => void expect(find(tree, (one) => one.type === EntryForm).props.startAt).toBeUndefined()
    ])
    expect(html).toContain('<form')
  })
})

describe('the check of a form', () => {
  const of = (test: Parameters<typeof checkOf>[0], mm = '', a = 'a/slot', b = 'b/tab') => checkOf(test, a, b, mm)

  test('is none when no test is chosen', () => {
    expect(of('')).toEqual({})
  })

  test('takes 0.3 mm for lines up and 0 for fits inside unless it is told, and needs one for a clearance', () => {
    expect(of('lines-up')).toEqual({ check: { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0.3 } })
    expect(of('fits-inside')).toEqual({ check: { test: 'fits-inside', a: 'a/slot', b: 'b/tab', mm: 0 } })
    expect(of('clearance')).toEqual({ problem: 'A clearance needs its distance in mm.' })
    expect(of('clearance', '2')).toEqual({ check: { test: 'clearance', a: 'a/slot', b: 'b/tab', mm: 2 } })
  })

  test('reads a decimal comma, and refuses what is no distance', () => {
    expect(of('lines-up', ' 0,5 ')).toEqual({ check: { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0.5 } })
    for (const mm of ['-1', 'two', 'Infinity']) expect(of('lines-up', mm)).toEqual({ problem: 'mm is a number of 0 or more.' })
  })

  test('names two refs', () => {
    expect(of('lines-up', '', ' ', 'b/tab')).toEqual({ problem: 'A check names two refs.' })
  })
})
