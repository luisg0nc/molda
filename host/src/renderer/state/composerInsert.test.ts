import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { composerInsert, spliced } from './composerInsert'
import { pressRig } from './pressRig'
import { actions } from './store'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }

/** What a press of the person's is, to the browser: its activation is live. */
const activation = (isActive: boolean): void => void vi.stubGlobal('navigator', { userActivation: { isActive } })

let box: { value: string; start: number; end: number; focused: number }
let stop: () => void

let rig: ReturnType<typeof pressRig>
/** A call from the handler of a click of the person's. */
function insert(text: string): void {
  let thrown: unknown
  rig.deal('click', () => {
    try {
      composerInsert.insert(text)
    } catch (e) {
      thrown = e
    }
  })
  if (thrown) throw thrown
}

/** A box as the composer is: it holds a text and a selection, and takes what is put at the caret. */
beforeEach(() => {
  rig = pressRig()
  actions.reset()
  actions.openProject(project)
  activation(true)
  box = { value: 'hello world', start: 6, end: 11, focused: 0 }
  stop = composerInsert.register({
    put(text) {
      const next = spliced(box.value, box.start, box.end, text)
      box.value = next.value
      box.start = box.end = next.caret
    },
    focus: () => void box.focused++
  })
})
afterEach(() => {
  stop()
  rig.stop()
  vi.unstubAllGlobals()
})

describe('spliced', () => {
  test('puts the text at the caret, and the caret after it', () => {
    expect(spliced('hello world', 5, 5, ',')).toEqual({ value: 'hello, world', caret: 6 })
  })
  test('puts the text in place of what is selected', () => {
    expect(spliced('hello world', 6, 11, 'there')).toEqual({ value: 'hello there', caret: 11 })
  })
  test('reads a reversed selection as the one it is', () => {
    expect(spliced('hello world', 11, 6, 'x')).toEqual({ value: 'hello x', caret: 7 })
  })
})

describe('composerInsert.insert', () => {
  test('lands at the caret, replacing a selection, and moves the focus to the box', () => {
    insert('there')
    expect(box).toMatchObject({ value: 'hello there', start: 11, end: 11, focused: 1 })
  })

  test('takes new lines', () => {
    box = { value: '', start: 0, end: 0, focused: 0 }
    insert('a\nb')
    expect(box.value).toBe('a\nb')
  })

  test('takes 1 and 2000 characters, and throws for 0 and 2001 with the box as it was', () => {
    insert('x'.repeat(2000))
    expect(box.value).toBe('hello ' + 'x'.repeat(2000))
    const before = { ...box }
    expect(() => insert('')).toThrow('chat.insert takes 1 to 2000 characters, not 0')
    expect(() => insert('x'.repeat(2001))).toThrow('chat.insert takes 1 to 2000 characters, not 2001')
    expect(() => insert(7 as unknown as string)).toThrow('chat.insert takes a string')
    expect(box).toEqual(before)
  })

  test('throws with no project open, and leaves the box alone', () => {
    actions.closeProject()
    expect(() => insert('x')).toThrow('chat.insert needs a project to be open')
    expect(box).toMatchObject({ value: 'hello world', focused: 0 })
  })

  test('throws outside the dispatch of a press, though the browser still holds the activation, and leaves the box as it was', () => {
    rig.deal('keydown')
    expect(() => composerInsert.insert('x')).toThrow("chat.insert can be called only in the handler of the person's own act")
    expect(box).toMatchObject({ value: 'hello world', focused: 0 })
  })

  test('throws in a press that gave the browser no activation', () => {
    activation(false)
    expect(() => insert('x')).toThrow("chat.insert can be called only in the handler of the person's own act")
    expect(box).toMatchObject({ value: 'hello world', focused: 0 })
  })

  test('throws where the browser cannot say whether it is a press', () => {
    vi.stubGlobal('navigator', {})
    expect(() => insert('x')).toThrow("chat.insert can be called only in the handler of the person's own act")
  })

  test('throws where the chat has no box to write in', () => {
    stop()
    expect(() => insert('x')).toThrow('chat.insert has no box to write in: the chat is not on show or its session has ended')
  })

  test('sends nothing: it only calls the box', () => {
    const send = vi.fn()
    vi.stubGlobal('window', { molda: { chat: { send } } })
    insert('x')
    expect(send).not.toHaveBeenCalled()
  })
})
