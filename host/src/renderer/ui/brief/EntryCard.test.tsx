import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import { drive, elements, find, named, words } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { Confirm } from '../Confirm'
import { attempt } from './act'
import { Answers } from './Answers'
import { EntryCard, type EntryCardProps, whenWords, whoWords } from './EntryCard'

/** Noon here on 3 March, and times of that day and of those before it, in this computer's zone. */
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 2, day, hour, minute).toISOString()
const NOW = new Date(2026, 2, 3, 12, 0).getTime()

const entry = (over: Partial<Entry> = {}): Entry => ({ id: 'E7', kind: 'decision', scope: { on: 'item', item: 'a' }, text: 'Two of them, in a row', by: 'agent', madeAt: at(3, 10, 15), ...over })
const OPEN = { options: ['Up', 'Down'], multi: false, state: 'open' as const }
const question = (over: Partial<Entry> = {}): Entry => entry({ kind: 'question', text: 'a: Which way up?', question: OPEN, madeAt: at(3, 11, 52), ...over })

const NOTHING = { onAnswer: () => {}, onAdopt: () => {}, onEdit: () => {}, onRemove: () => {}, onMove: () => {} }
const TO = [
  { scope: { on: 'project' as const }, label: 'The whole project' },
  { scope: { on: 'item' as const, item: 'a' }, label: 'a' },
  { scope: { on: 'item' as const, item: 'b' }, label: 'b' }
]
const draw = (over: Partial<EntryCardProps> & Pick<EntryCardProps, 'entry'>): string => renderToStaticMarkup(<EntryCard now={NOW} moveTo={TO} {...NOTHING} {...over} />)
const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|div|option)>/g, ' ')).replace(/\s+/g, ' ').trim()
/** The words of the card's buttons. */
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => plainText(m[1]!))

describe('an entry', () => {
  test('says its kind, its words, when it was written and by whom', () => {
    const html = draw({ entry: entry() })
    expect(read(html)).toContain('Decision Two of them, in a row')
    expect(read(html)).toContain('Claude Agreed 10:15')
    expect(html).toContain('aria-label="Decision E7"')
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/)
  })

  test('says of one that was brought over which toolkit brought it, beside who wrote it', () => {
    // With no toolkit listed to name it, its id is what there is.
    expect(read(draw({ entry: entry({ adopted: 'example' }) }))).toContain('Claude, brought from example')
    expect(read(draw({ entry: entry({ by: 'person', adopted: 'example' }) }))).toContain('You, brought from example')
    expect(read(draw({ entry: entry() }))).not.toContain('brought from')
  })

  test('has the chip of its scope only when it is given one', () => {
    expect(read(draw({ entry: entry(), scopeLabel: 'a sits in b' }))).toContain('a sits in b')
    expect(draw({ entry: entry() })).not.toContain('molda-chip')
    // Review Focus 1.
    expect(read(draw({ entry: entry(), scopeLabel: 'box (gone)' }))).toContain('box (gone)')
  })

  test('offers Edit on the person’s alone, and "Make it yours" on Claude’s alone, each with Remove', () => {
    expect(buttons(draw({ entry: entry({ by: 'person' }) }))).toEqual(['Edit', 'Remove'])
    expect(buttons(draw({ entry: entry() }))).toEqual(['Make it yours', 'Remove'])
  })

  test('offers nothing that no one would hear', () => {
    expect(renderToStaticMarkup(<EntryCard entry={entry()} now={NOW} />)).not.toContain('<button')
  })

  test("says a check's state on its spine and its lamp, and the verdict's words under the test it makes", () => {
    const check = { test: 'lines-up' as const, a: 'a/slot', b: 'b/tab', mm: 0.3 }
    const verdict = { state: 'passing' as const, words: 'Passing, 0.12 mm', checkedAt: at(3, 11) }
    const of = (over: Partial<Entry>): string => draw({ entry: entry({ kind: 'requirement', check, ...over }) })
    const passing = of({ verdict })
    expect(passing).toContain('data-state="pass"')
    expect(passing).toMatch(/<span class="entry-state" data-tone="pass">Passing<\/span>/)
    expect(read(passing)).toContain('Lines up Passing, 0.12 mm')
    expect(read(passing)).toContain('10:15')
    const failing = of({ verdict: { ...verdict, state: 'failing', words: 'Failing, 0.84 mm off' } })
    expect(failing).toContain('data-state="fail"')
    expect(failing).toMatch(/data-tone="fail">Failing<\/span>/)
    expect(failing).toContain('Failing, 0.84 mm off')
    const unchecked = of({})
    expect(unchecked).toContain('data-state="none"')
    expect(unchecked).toMatch(/data-tone="none">Not checked<\/span>/)
    expect(unchecked).toContain('Not checked yet')
    expect(read(of({ check: { ...check, test: 'clearance', mm: 2 } }))).toContain('Clearance of 2 mm')
    expect(read(of({ check: { ...check, test: 'fits-inside' } }))).toContain('Fits inside')
    // A toolkit's check says what it is by its verdict alone.
    expect(of({ check: { test: 'toolkit', toolkit: 'example', check: 'long', params: {} } })).not.toContain('entry-test')
    expect(draw({ entry: entry() })).toContain('data-state="plain"')
  })

  test('of a check that is not checked says what it last said that was an answer', () => {
    const check = { test: 'lines-up' as const, a: 'a/slot', b: 'b/tab', mm: 0.3 }
    const last = { state: 'passing' as const, words: 'Passing, 0.12 mm', checkedAt: at(3, 9) }
    const html = draw({ entry: entry({ kind: 'requirement', check, verdict: { state: 'unchecked', words: 'Not checked: a is gone', checkedAt: at(3, 11), last } }) })
    expect(read(html)).toContain('Not checked: a is gone Last: Passing, 0.12 mm')
  })

  test('of a reference names its file and its size', () => {
    const html = draw({ entry: entry({ kind: 'reference', by: 'person', reference: { file: 'brief/files/aa-side.png', name: 'side.png', type: 'image', bytes: 1258291 } }) })
    expect(read(html)).toContain('side.png 1.2 MB')
  })

  test('names who wrote it', () => {
    expect(whoWords(entry({ by: 'person' }), undefined)).toBe('You')
    expect(whoWords(entry(), undefined)).toBe('Claude')
    expect(whoWords(entry(), 13)).toBe('Claude, prompt 13')
    expect(whoWords(entry({ by: 'person', from: { by: 'agent', at: at(1, 9) } }), 13)).toBe('Yours, from Claude')
    expect(read(draw({ entry: entry(), promptNumber: 13 }))).toContain('Claude, prompt 13')
  })

  test('says when: the time of today, "Yesterday", then the date', () => {
    const when = (e: Entry): string => whenWords(e, NOW, 'en-GB')
    expect(when(entry({ by: 'person', kind: 'words' }))).toBe('10:15')
    expect(when(entry({ kind: 'words', madeAt: at(2, 23, 59) }))).toBe('Yesterday')
    expect(when(entry({ kind: 'words', madeAt: at(1, 8) }))).toBe('1 Mar')
    expect(when(entry({ kind: 'words', madeAt: new Date(2025, 10, 5).toISOString() }))).toBe('5 Nov 2025')
    expect(when(entry())).toBe('Agreed 10:15')
    expect(when(entry({ madeAt: at(2, 9) }))).toBe('Agreed yesterday')
    expect(when(question())).toBe('Asked at 11:52')
    expect(when(question({ madeAt: at(2, 9) }))).toBe('Asked yesterday')
    expect(when(question({ madeAt: at(1, 9) }))).toBe('Asked on 1 Mar')
    expect(when(entry({ madeAt: 'never' }))).toBe('')
  })
})

describe('a question', () => {
  test('that is open says it waits, with its options and a way to answer another way', () => {
    const html = draw({ entry: question() })
    expect(read(html)).toContain('Question Waiting for you')
    expect(html).toContain('data-state="open"')
    // A question is Claude's and stays so: no "Make it yours".
    expect(buttons(html)).toEqual(['Up', 'Down', 'Answer another way', 'Remove'])
    expect(html).not.toContain('<input')
    expect(read(html)).toContain('Claude Asked at 11:52')
    // The field comes at the press.
    const open = drive(Answers, { question: { text: 'a: Which way up?', options: ['Up'], multi: false }, other: 'behind' as const, onAnswer: () => {} }, [(tree) => named(tree, 'Answer another way').props.onClick()])
    expect(open).toMatch(/<input[^>]*aria-label="Other answer to a: Which way up\?"[^>]*placeholder="Other"/)
  })

  test('that was answered shows its answer and where it was given, with no options left', () => {
    const answered = (where: 'chat' | 'list' | 'agent'): string => read(draw({ entry: question({ question: { ...OPEN, state: 'answered', answer: 'Down', where } }) }))
    expect(answered('list')).toContain('Answered in the list: Down')
    expect(answered('chat')).toContain('Answered in the chat: Down')
    expect(answered('agent')).toContain('Answered in the chat: Down')
    const html = draw({ entry: question({ question: { ...OPEN, state: 'answered', answer: 'Down', where: 'list' } }) })
    expect(buttons(html)).not.toContain('Up')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('data-state="open"')
    expect(read(html)).toContain('Question Answered')
  })

  test('that was dropped says why', () => {
    expect(read(draw({ entry: question({ question: { ...OPEN, state: 'dropped', why: 'Declined in the chat' } }) }))).toContain('Declined in the chat')
    expect(read(draw({ entry: question({ question: { ...OPEN, state: 'dropped' } }) }))).toContain('Dropped')
  })

  test('can be moved, Claude’s too, to anything but where it is; a decision of Claude’s cannot', () => {
    const html = draw({ entry: question() })
    const choices = [...html.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => m[1])
    expect(choices).toEqual(['Move to', 'The whole project', 'b'])
    expect(draw({ entry: entry() })).not.toContain('<select')
    expect(draw({ entry: question({ by: 'person' }) })).toContain('<select')
  })

  test('is moved to what is chosen', async () => {
    const onMove = vi.fn(async () => {})
    drive(EntryCard, { entry: question(), moveTo: TO, onMove, now: NOW }, [
      (tree) => find(tree, (one) => one.type === 'select').props.onChange({ target: { value: '2' } })
    ])
    await Promise.resolve()
    expect(onMove).toHaveBeenCalledExactlyOnceWith({ on: 'item', item: 'b' })
  })
})

describe('answering from a card', () => {
  const asked = { text: 'a: Which way up?', options: ['Up', 'Down'], multi: false }
  const disabled = (tree: Parameters<typeof elements>[0]): boolean[] => elements(tree).filter((one) => one.type === 'button').map((one) => one.props.disabled === true)

  test('is one call for an option pressed, and the card waits for main with its buttons put by', async () => {
    const onAnswer = vi.fn(() => new Promise<never>(() => {}))
    let after: boolean[] = []
    drive(Answers, { question: asked, onAnswer }, [
      (tree) => {
        named(tree, 'Down').props.onClick()
        // Again before it is drawn once more.
        named(tree, 'Down').props.onClick()
        named(tree, 'Up').props.onClick()
      },
      (tree) => void (after = disabled(tree))
    ])
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('Down')
    expect(after).toEqual([true, true])
  })

  test('takes what is written in "Other" at Enter, and nothing blank', () => {
    const onAnswer = vi.fn()
    const key = (name: string) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, nativeEvent: { isComposing: false }, preventDefault: () => {} })
    const field = (tree: Parameters<typeof elements>[0]) => find(tree, (one) => one.type === 'input')
    drive(Answers, { question: asked, onAnswer }, [
      (tree) => field(tree).props.onKeyDown(key('Enter')),
      (tree) => field(tree).props.onChange({ target: { value: '  Sideways ' } }),
      (tree) => field(tree).props.onKeyDown(key('Enter'))
    ])
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('Sideways')
  })

  test('of a question that takes several holds each pressed until "Answer", in the order of the options', () => {
    const onAnswer = vi.fn()
    let pressed: unknown[] = []
    drive(Answers, { question: { ...asked, multi: true }, onAnswer }, [
      (tree) => named(tree, 'Down').props.onClick(),
      (tree) => named(tree, 'Up').props.onClick(),
      (tree) => {
        pressed = ['Up', 'Down'].map((name) => named(tree, name).props['aria-pressed'])
        expect(onAnswer).not.toHaveBeenCalled()
        named(tree, 'Answer').props.onClick()
      }
    ])
    expect(pressed).toEqual([true, true])
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('Up, Down')
  })

  test('is refused in the words main gives, whether it answers with them or rejects', async () => {
    expect(await attempt(() => {})).toBeNull()
    expect(await attempt(async () => ({ ok: true }))).toBeNull()
    expect(await attempt(async () => ({ ok: false, refusal: 'Already answered in the chat: "Up".' }))).toBe('Already answered in the chat: "Up".')
    expect(await attempt(() => Promise.reject(new Error("Error invoking remote method 'brief:edit': Error: E7 is Claude's: make it yours first.")))).toBe("E7 is Claude's: make it yours first.")
    expect(
      await attempt(() => {
        throw new Error('No project is open.')
      })
    ).toBe('No project is open.')
  })
})

describe('a card with the focus', () => {
  const key = (name: string, over: object = {}) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, defaultPrevented: false, repeat: false, target: { tagName: 'ARTICLE' }, preventDefault: vi.fn(), ...over })
  const card = (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.type === 'article')
  const press = (e: ReturnType<typeof key>) => (tree: Parameters<typeof find>[0]) => card(tree).props.onKeyDown(e)

  test('is a stop of the keys', () => {
    expect(draw({ entry: entry() })).toContain('tabindex="0"')
  })

  test('is edited with E where its words are the person’s', () => {
    const e = key('e')
    expect(drive(EntryCard, { entry: entry({ by: 'person' }), onEdit: () => {}, now: NOW }, [press(e)])).toContain('<textarea')
    expect(e.preventDefault).toHaveBeenCalled()
    const claude = key('e')
    expect(drive(EntryCard, { entry: entry(), onEdit: () => {}, now: NOW }, [press(claude)])).not.toContain('<textarea')
    expect(claude.preventDefault).not.toHaveBeenCalled()
  })

  test('is removed with Delete, after its yes', () => {
    const onRemove = vi.fn()
    let asks = false
    // The question notes what had the focus.
    vi.stubGlobal('document', { activeElement: null, body: null })
    vi.stubGlobal('HTMLElement', class {})
    drive(EntryCard, { entry: entry(), onRemove, now: NOW }, [press(key('Delete')), (tree) => void (asks = elements(tree).some((one) => one.type === Confirm))])
    vi.unstubAllGlobals()
    expect(asks).toBe(true)
    expect(onRemove).not.toHaveBeenCalled()
  })

  test('is removed on a Mac with Backspace too, after its yes, but not from a field', () => {
    const asked = (platform: string, over: object = {}): boolean => {
      let asks = false
      vi.stubGlobal('window', { molda: { platform } })
      vi.stubGlobal('document', { activeElement: null, body: null })
      vi.stubGlobal('HTMLElement', class {})
      const onRemove = vi.fn()
      drive(EntryCard, { entry: entry(), onRemove, now: NOW }, [press(key('Backspace', over)), (tree) => void (asks = elements(tree).some((one) => one.type === Confirm))])
      vi.unstubAllGlobals()
      expect(onRemove).not.toHaveBeenCalled()
      return asks
    }
    expect(asked('darwin')).toBe(true)
    expect(asked('linux')).toBe(false)
    for (const target of [{ tagName: 'INPUT', type: 'text' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }]) expect([target.tagName, asked('darwin', { target })]).toEqual([target.tagName, false])
  })

  test('of Claude’s is made the person’s with M', async () => {
    const onAdopt = vi.fn(async () => {})
    drive(EntryCard, { entry: entry(), onAdopt, now: NOW }, [press(key('m'))])
    await Promise.resolve()
    expect(onAdopt).toHaveBeenCalledOnce()
  })

  test('of a question hears nothing of M', () => {
    const onAdopt = vi.fn()
    const e = key('m')
    const asked = entry({ kind: 'question', question: { options: ['Yes', 'No'], multi: false, state: 'open' } })
    drive(EntryCard, { entry: asked, onAdopt, now: NOW }, [press(e)])
    expect(onAdopt).not.toHaveBeenCalled()
    expect(e.preventDefault).not.toHaveBeenCalled()
  })

  test('hears no key that is typed in a field of its own, held down, in a chord or taken already', () => {
    const onAdopt = vi.fn()
    drive(EntryCard, { entry: entry(), onAdopt, now: NOW }, [press(key('m', { target: { tagName: 'INPUT', type: 'text' } })), press(key('m', { target: { tagName: 'SELECT' } })), press(key('m', { repeat: true })), press(key('m', { ctrlKey: true })), press(key('m', { defaultPrevented: true }))])
    expect(onAdopt).not.toHaveBeenCalled()
  })
})

describe('what a card does to its entry', () => {
  test('takes over one of Claude’s', async () => {
    const onAdopt = vi.fn(async () => {})
    drive(EntryCard, { entry: entry(), onAdopt, now: NOW }, [(tree) => named(tree, 'Make it yours').props.onClick()])
    await Promise.resolve()
    expect(onAdopt).toHaveBeenCalledOnce()
  })

  test('saves the person’s new words', async () => {
    const onEdit = vi.fn(async () => {})
    drive(EntryCard, { entry: entry({ by: 'person' }), onEdit, now: NOW }, [
      (tree) => named(tree, 'Edit').props.onClick(),
      (tree) => find(tree, (one) => one.type === 'textarea').props.onChange({ target: { value: ' Three of them ' } }),
      (tree) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: () => {} })
    ])
    await Promise.resolve()
    expect(onEdit).toHaveBeenCalledExactlyOnceWith('Three of them')
  })

  // The drawer it may be in closes at Esc, and passes over a press that was taken.
  test('leaves the words as they were at Esc, and takes the press for itself', () => {
    const preventDefault = vi.fn()
    const html = drive(EntryCard, { entry: entry({ by: 'person' }), onEdit: () => {}, now: NOW }, [
      (tree) => named(tree, 'Edit').props.onClick(),
      (tree) => find(tree, (one) => one.type === 'textarea').props.onKeyDown({ key: 'Escape', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, nativeEvent: { isComposing: false }, preventDefault })
    ])
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(html).not.toContain('<textarea')
  })

  test('asks before it removes one, which cannot be undone', async () => {
    const onRemove = vi.fn(async () => {})
    let asked = ''
    drive(EntryCard, { entry: entry({ by: 'person' }), onRemove, now: NOW }, [
      (tree) => named(tree, 'Remove').props.onClick(),
      (tree) => {
        const confirm = find(tree, (one) => one.type === Confirm)
        asked = `${confirm.props.label} ${words(confirm.props.children)}`
        expect(onRemove).not.toHaveBeenCalled()
        confirm.props.onAccept()
      }
    ])
    await Promise.resolve()
    expect(asked).toContain('Remove this entry?')
    expect(onRemove).toHaveBeenCalledOnce()
  })
})
