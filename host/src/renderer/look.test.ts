// What the window does when main asks it for a picture.

import { ORIGIN } from '@molda/sdk'
import type { ViewDef } from '@molda/sdk/ui'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../shared/items'
import type { LookRequest } from '../shared/look'
import { FakeElement } from '../test/fakeElement'
import { pngOf } from '../test/png'
import { connectLook } from './look'
import { actions } from './state/store'
import { uiViews } from './toolkits/views'

const todo: ItemState = { id: 'todo', toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }] }
const request = (over: Partial<LookRequest> = {}): LookRequest => ({
  projectId: 'p1', view: 'todo/text', ref: null, camera: null, size: { width: 1280, height: 800 }, options: {}, timeoutMs: 15_000, ...over
})
const good = { data: pngOf(1280, 800), mimeType: 'image/png' as const, width: 1280, height: 800 }

let ask: (question: { id: number; kind: string; request: unknown }) => void
let answered: Array<[number, unknown]>
let listed: () => Promise<ItemState[]>
let body: FakeElement
let off: () => void

beforeEach(() => {
  vi.useFakeTimers()
  uiViews.reset()
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
  answered = []
  listed = async () => [todo]
  body = new FakeElement()
  vi.stubGlobal('document', { body, createElement: () => new FakeElement() })
  vi.stubGlobal('window', {
    molda: {
      items: { list: () => listed() },
      view: { onAsk: (cb: typeof ask) => ((ask = cb), () => {}), answer: (id: number, answer: unknown) => void answered.push([id, answer]) }
    }
  })
  off = connectLook('p1')
})
afterEach(() => {
  off()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function register(capture: ViewDef['capture']): { unmounted: number } {
  const seen = { unmounted: 0 }
  uiViews.add('example', 'note', 'text', { mount: () => () => void seen.unmounted++, capture })
  uiViews.stand('example', { state: 'loaded' })
  return seen
}

/** Main's question, and the answer once the window has given it. */
async function asked(over: Partial<LookRequest> = {}, waitMs = 0): Promise<unknown> {
  ask({ id: 7, kind: 'look', request: request(over) })
  await vi.advanceTimersByTimeAsync(waitMs)
  expect(answered).toHaveLength(1)
  expect(answered[0][0]).toBe(7)
  return answered.pop()![1]
}

describe('a look main asks for', () => {
  test("is answered with what the view's capture gives", async () => {
    const capture = vi.fn(async () => ({ ...good, extra: () => {} }))
    register(capture)
    // Only what a picture is goes back: whatever else was in it could not be sent.
    expect(await asked({ options: { lines: 3 } })).toEqual({ picture: good })
    expect(capture).toHaveBeenCalledWith({ lines: 3 }, { width: 1280, height: 800 }, expect.anything())
  })

  test("passes on no list of what was left out that a view's capture makes up", async () => {
    register(async () => ({ ...good, notDrawn: [{ id: 'todo', problem: 'so it says' }] }))
    expect(await asked()).toEqual({ picture: good })
  })

  test('leaves a question of another kind to whoever it is for', async () => {
    ask({ id: 1, kind: 'show', request: {} })
    await vi.advanceTimersByTimeAsync(0)
    expect(answered).toEqual([])
  })

  test('is refused for a project that is not on show, and for an item that is not there', async () => {
    expect(await asked({ projectId: 'p2' })).toEqual({ error: 'todo/text was not pictured: that project is not on show.' })
    listed = async () => []
    expect(await asked()).toEqual({ error: 'todo/text cannot be pictured: there is no item "todo".' })
  })

  test('says what the view said of why it cannot', async () => {
    register(undefined)
    expect(await asked()).toEqual({ error: 'todo/text cannot be pictured.' })
  })

  test('answers in words a capture that hangs, at the time it is given, and unmounts the view', async () => {
    const seen = register(() => new Promise(() => {}))
    ask({ id: 7, kind: 'look', request: request({ timeoutMs: 9_000 }) })
    await vi.advanceTimersByTimeAsync(8_999)
    expect(answered).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(answered).toEqual([[7, { error: 'todo/text did not give a picture in 15 s.' }]])
    expect(seen.unmounted).toBe(1)
  })

  test('is given up when the items cannot be listed in time', async () => {
    listed = () => new Promise(() => {})
    expect(await asked({ timeoutMs: 100 }, 100)).toEqual({ error: 'todo/text did not give a picture in 15 s.' })
  })

  test('takes no JPEG for a picture', async () => {
    register(async () => ({ ...good, data: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), mimeType: 'image/jpeg' as 'image/png' }))
    expect(await asked()).toEqual({ error: 'todo/text gave no picture MOLDA can pass on: it is not a PNG.' })
  })
})
