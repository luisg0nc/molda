import type { Frame, Stage } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { ItemState } from './items'
import { cameraProblem, MAX_LABEL, MOST_LABELS, MOST_STAGED_ITEMS, MOST_STAGED_REFS, MOST_STAGED_VIEWS, sizeProblem, stagedScene, stageProblem } from './stage'

const SCENE = [{ id: 'scene', name: '3D' }]
const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({
  id,
  toolkit: 'kit',
  kind: 'part',
  kindName: 'Part',
  frame: { position: [0, 0, 0], rotation: [0, 0, 0] },
  placedWith: null,
  state: 'ready',
  views: SCENE,
  ...over
})
const at = (position: [number, number, number], rotation: [number, number, number] = [0, 0, 0]): Frame => ({ position, rotation })
const project = ['a', 'b', 'c'].map((id) => ({ id }))

describe('the limits', () => {
  test('are the ones the SDK says', () => {
    expect([MOST_STAGED_ITEMS, MOST_STAGED_REFS, MOST_LABELS, MAX_LABEL, MOST_STAGED_VIEWS]).toEqual([200, 500, 50, 60, 4])
  })
})

describe('what is wrong with a stage', () => {
  test('nothing, of the least and of a whole one', () => {
    expect(stageProblem({ items: ['a', 'b'] }, project)).toBeNull()
    expect(
      stageProblem(
        {
          items: ['a', 'b'],
          hidden: ['a/hole'],
          moves: { a: [0, 0, 10], 'b/lid': [1, 2, 3] },
          emphasis: ['a', 'b/lid'],
          labels: [{ ref: 'a', text: 'First' }, { ref: 'b/lid', text: 'Lid' }]
        },
        project
      )
    ).toBeNull()
  })

  test.each<[string, unknown, string]>([
    ['no object', null, 'a stage is an object with items, and hidden, moves, emphasis and labels if it has them'],
    ['a list', [], 'a stage is an object with items, and hidden, moves, emphasis and labels if it has them'],
    ['another field', { items: ['a'], camera: {} }, '"camera" is no field of a stage: they are items, hidden, moves, emphasis and labels'],
    ['items that are no list', { items: 'a' }, 'stage.items is a list of the ids of items'],
    ['no items', {}, 'stage.items is a list of the ids of items'],
    ['an id that is no item', { items: ['a', 'zz'] }, 'stage.items[1] is no item of the project'],
    ['an id that is no string', { items: [3] }, 'stage.items[0] is no item of the project'],
    ['an id twice', { items: ['a', 'b', 'a'] }, 'stage.items[2] repeats "a"'],
    ['hidden that is no list', { items: ['a'], hidden: 'a/x' }, 'stage.hidden is a list of refs'],
    ['a hidden ref with no rest', { items: ['a'], hidden: ['a'] }, 'stage.hidden[0] is not a ref within an item of stage.items'],
    ['a hidden ref of an item not in items', { items: ['a'], hidden: ['b/hole'] }, 'stage.hidden[0] is not a ref within an item of stage.items'],
    ['a hidden ref that is none', { items: ['a'], hidden: ['a/x y'] }, 'stage.hidden[0] is not a ref within an item of stage.items'],
    ['moves that are no object', { items: ['a'], moves: [] }, 'stage.moves is an object of refs, each with how far it is moved'],
    ['a move that is no item and no ref of one', { items: ['a'], moves: { b: [0, 0, 1] } }, 'stage.moves["b"] is no item and no ref of an item of stage.items'],
    ['a move of two numbers', { items: ['a'], moves: { a: [0, 1] } }, 'stage.moves["a"] is three finite numbers, none past 1e9 mm'],
    ['a move that is not finite', { items: ['a'], moves: { a: [0, 1, Number.NaN] } }, 'stage.moves["a"] is three finite numbers, none past 1e9 mm'],
    ['a move past 1e9', { items: ['a'], moves: { a: [2e9, 0, 0] } }, 'stage.moves["a"] is three finite numbers, none past 1e9 mm'],
    ['emphasis that is no list', { items: ['a'], emphasis: 'a' }, 'stage.emphasis is a list of items and refs'],
    ['an emphasis of an item not in items', { items: ['a'], emphasis: ['b'] }, 'stage.emphasis[0] is no item and no ref of an item of stage.items'],
    ['labels that are no list', { items: ['a'], labels: {} }, 'stage.labels is a list of { ref, text }'],
    ['a label that is no object', { items: ['a'], labels: ['a'] }, 'stage.labels[0] is { ref, text }'],
    ['a label with another field', { items: ['a'], labels: [{ ref: 'a', text: 'x', at: 1 }] }, 'stage.labels[0] is { ref, text }'],
    ['a label of an item not in items', { items: ['a'], labels: [{ ref: 'b', text: 'x' }] }, 'stage.labels[0].ref is no item and no ref of an item of stage.items'],
    ['a label with no text', { items: ['a'], labels: [{ ref: 'a', text: '' }] }, 'stage.labels[0].text is 1 to 60 characters on one line'],
    ['a label of 61 characters', { items: ['a'], labels: [{ ref: 'a', text: 'x'.repeat(61) }] }, 'stage.labels[0].text is 1 to 60 characters on one line'],
    ['a label with a new line', { items: ['a'], labels: [{ ref: 'a', text: 'one\ntwo' }] }, 'stage.labels[0].text is 1 to 60 characters on one line']
  ])('is said in words for %s', (_what, value, words) => {
    expect(stageProblem(value, project)).toBe(words)
  })

  test('has the most items, refs and labels there may be, and not one more', () => {
    const ids = Array.from({ length: MOST_STAGED_ITEMS + 1 }, (_, i) => `i${i}`)
    const everyone = ids.map((id) => ({ id }))
    expect(stageProblem({ items: ids.slice(0, MOST_STAGED_ITEMS) }, everyone)).toBeNull()
    expect(stageProblem({ items: ids }, everyone)).toBe('stage.items names 201 items: 200 at most')
    const refs = (n: number): string[] => Array.from({ length: n }, (_, i) => `a/n${i}`)
    expect(stageProblem({ items: ['a'], hidden: refs(MOST_STAGED_REFS) }, project)).toBeNull()
    expect(stageProblem({ items: ['a'], hidden: refs(MOST_STAGED_REFS + 1) }, project)).toBe('stage.hidden names 501 refs: 500 at most')
    expect(stageProblem({ items: ['a'], emphasis: refs(MOST_STAGED_REFS + 1) }, project)).toBe('stage.emphasis names 501 refs: 500 at most')
    const moves = (n: number): Record<string, [number, number, number]> => Object.fromEntries(refs(n).map((ref) => [ref, [0, 0, 1]]))
    expect(stageProblem({ items: ['a'], moves: moves(MOST_STAGED_REFS) }, project)).toBeNull()
    expect(stageProblem({ items: ['a'], moves: moves(MOST_STAGED_REFS + 1) }, project)).toBe('stage.moves names 501 refs: 500 at most')
    const labels = (n: number): Array<{ ref: string; text: string }> => Array.from({ length: n }, () => ({ ref: 'a', text: 'x' }))
    expect(stageProblem({ items: ['a'], labels: labels(MOST_LABELS) }, project)).toBeNull()
    expect(stageProblem({ items: ['a'], labels: labels(MOST_LABELS + 1) }, project)).toBe('stage.labels names 51 labels: 50 at most')
    expect(stageProblem({ items: ['a'], labels: [{ ref: 'a', text: 'x'.repeat(MAX_LABEL) }] }, project)).toBeNull()
  })
})

describe('what is wrong with a camera', () => {
  test('nothing, of one that looks at something', () => {
    expect(cameraProblem({ position: [100, -100, 100], target: [0, 0, 0] })).toBeNull()
  })

  test.each<[string, unknown, string]>([
    ['no object', 5, 'a camera is an object with position and target'],
    ['one point twice', { position: [1, 2, 3], target: [1, 2, 3] }, 'camera.position and camera.target are one point, so it looks at nothing'],
    ['a number past 1e9', { position: [2e9, 0, 0], target: [0, 0, 0] }, 'camera.position is three finite numbers, none past 1e9 mm'],
    ['no target', { position: [1, 2, 3] }, 'camera.target is three finite numbers, none past 1e9 mm'],
    ['another field', { position: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1] }, '"up" is no field of a camera: they are position and target']
  ])('is said in words for %s', (_what, value, words) => {
    expect(cameraProblem(value)).toBe(words)
  })
})

describe('what is wrong with a size', () => {
  test('nothing, of the least and the most', () => {
    expect(sizeProblem({ width: 800, height: 500 })).toBeNull()
    expect(sizeProblem({ width: 400, height: 2000 })).toBeNull()
  })

  test.each<[string, unknown, string]>([
    ['no object', 'big', 'a size is an object with width and height'],
    ['399', { width: 399, height: 500 }, 'size.width is a whole number from 400 to 2000'],
    ['2001', { width: 800, height: 2001 }, 'size.height is a whole number from 400 to 2000'],
    ['800.5', { width: 800.5, height: 500 }, 'size.width is a whole number from 400 to 2000'],
    ['no height', { width: 800 }, 'size.height is a whole number from 400 to 2000'],
    ['another field', { width: 800, height: 500, depth: 1 }, '"depth" is no field of a size: they are width and height']
  ])('is said in words for %s', (_what, value, words) => {
    expect(sizeProblem(value)).toBe(words)
  })
})

describe('what a stage draws', () => {
  const a = item('a', { frame: at([0, 0, 0]) })
  const b = item('b', { frame: at([60, 0, 0]) })

  test('the items named, in the order named, moved by their moves, and no other item', () => {
    const stage: Stage = { items: ['b', 'a'], moves: { b: [0, 0, 30] } }
    const other = item('z')
    const out = stagedScene([a, b, other], stage)
    expect(out.drawn.map((one) => one.id)).toEqual(['b', 'a'])
    expect(out.drawn[0]!.frame).toEqual(at([60, 0, 30]))
    expect(out.drawn[1]!.frame).toEqual(at([0, 0, 0]))
    expect(out.notDrawn).toEqual([])
  })

  test('changes nothing it was given', () => {
    const before = structuredClone([a, b])
    const out = stagedScene([a, b], { items: ['a', 'b'], moves: { b: [0, 0, 30] } })
    expect([a, b]).toEqual(before)
    expect(out.drawn[1]!.frame).not.toBe(b.frame)
    expect(out.drawn[0]!.frame).not.toBe(a.frame)
  })

  test('leaves out, in words, an item that is not placed, is gone, is not ready or has no 3D view', () => {
    const items = [
      a,
      item('free', { frame: null }),
      item('broken', { state: 'toolkit-failed', problem: 'it failed to start' }),
      item('off', { state: 'toolkit-off' }),
      item('flat', { views: [{ id: 'sheet', name: 'Sheet' }] })
    ]
    const out = stagedScene(items, { items: ['a', 'free', 'gone', 'broken', 'off', 'flat'] })
    expect(out.drawn.map((one) => one.id)).toEqual(['a'])
    expect(out.notDrawn).toEqual([
      { id: 'free', problem: 'not placed' },
      { id: 'gone', problem: 'gone' },
      { id: 'broken', problem: 'it failed to start' },
      { id: 'off', problem: 'not ready' },
      { id: 'flat', problem: 'has no 3D view' }
    ])
  })

  test('says of an item whose kind draws nothing that its kind draws nothing, before any other view or place it is said to have', () => {
    const tally = item('tally', { drawsNothing: true, views: [{ id: 'sum', name: 'Sum' }], frame: null })
    expect(stagedScene([a, tally], { items: ['a', 'tally'] }).notDrawn).toEqual([{ id: 'tally', problem: 'its kind draws nothing' }])
    // Said so whatever views or frame the window was told: it is never drawn in a stage.
    const told = item('tally', { drawsNothing: true })
    const out = stagedScene([told], { items: ['tally'] })
    expect(out.drawn).toEqual([])
    expect(out.notDrawn).toEqual([{ id: 'tally', problem: 'its kind draws nothing' }])
  })

  test('says the first thing that is wrong: gone, then not ready, then no 3D view, then not placed', () => {
    const bad = item('x', { state: 'toolkit-off', views: [], frame: null })
    expect(stagedScene([bad], { items: ['x'] }).notDrawn).toEqual([{ id: 'x', problem: 'not ready' }])
    const flatAndFree = item('x', { views: [], frame: null })
    expect(stagedScene([flatAndFree], { items: ['x'] }).notDrawn).toEqual([{ id: 'x', problem: 'has no 3D view' }])
  })

  test('draws a reference that is named', () => {
    const ref = item('rig', { reference: true })
    expect(stagedScene([ref], { items: ['rig'] }).drawn.map((one) => one.id)).toEqual(['rig'])
  })

  test('moves what stands on an item with it, and by its own move too', () => {
    const c = item('c', { frame: at([60, 0, 0]), placedWith: 'b' })
    const withB = stagedScene([a, b, c], { items: ['b', 'c'], moves: { b: [0, 0, 30] } })
    expect(withB.drawn.map((one) => one.frame!.position)).toEqual([[60, 0, 30], [60, 0, 30]])
    const both = stagedScene([a, b, c], { items: ['b', 'c'], moves: { b: [0, 0, 30], c: [5, 0, 0] } })
    expect(both.drawn[1]!.frame!.position).toEqual([65, 0, 30])
    expect(both.drawn[0]!.frame!.position).toEqual([60, 0, 30])
  })

  test('moves a follower with what it stands on through more than one, and when that one is not drawn', () => {
    const c = item('c', { frame: at([60, 0, 0]), placedWith: 'b' })
    const d = item('d', { frame: at([60, 0, 0]), placedWith: 'c' })
    const out = stagedScene([b, c, d], { items: ['d'], moves: { b: [0, 0, 10], c: [0, 5, 0] } })
    expect(out.drawn[0]!.frame!.position).toEqual([60, 5, 10])
  })

  test('does not hang on a circle of items placed with each other', () => {
    const x = item('x', { placedWith: 'y' })
    const y = item('y', { placedWith: 'x' })
    expect(stagedScene([x, y], { items: ['x', 'y'], moves: { x: [1, 0, 0] } }).drawn).toHaveLength(2)
  })

  test("turns a ref's move into the item's frame by the inverse of its rotation", () => {
    const turned = item('b', { frame: at([60, 0, 0], [0, 0, 90]) })
    const { controls } = stagedScene([turned], { items: ['b'], moves: { 'b/hole': [10, 0, 0] } })
    const by = controls.b!.offsets['b/hole']!
    expect(by[0]).toBeCloseTo(0)
    expect(by[1]).toBeCloseTo(-10)
    expect(by[2]).toBeCloseTo(0)
  })

  test('hides refs through the controls of their item, and gives every drawn item controls', () => {
    const { controls } = stagedScene([a, b], { items: ['a', 'b'], hidden: ['b/hole'] })
    expect(controls.b).toEqual({ clip: null, offsets: {}, hidden: ['b/hole'] })
    expect(controls.a).toEqual({ clip: null, offsets: {}, hidden: [] })
    expect(Object.keys(controls)).toEqual(['a', 'b'])
  })

  test('gives no controls to an item it does not draw, and no ref of one', () => {
    const free = item('free', { frame: null })
    const out = stagedScene([a, free], { items: ['a', 'free'], hidden: ['free/x'], moves: { 'free/x': [1, 0, 0] } })
    expect(Object.keys(out.controls)).toEqual(['a'])
  })

  test('gives the emphasis and the labels as they were, but those of items drawn', () => {
    const free = item('free', { frame: null })
    const stage: Stage = {
      items: ['a', 'b', 'free'],
      emphasis: ['a', 'b/lid', 'free', 'free/x'],
      labels: [{ ref: 'a', text: 'First' }, { ref: 'free', text: 'Loose' }, { ref: 'b/lid', text: 'Lid' }]
    }
    const out = stagedScene([a, b, free], stage)
    expect(out.emphasis).toEqual(['a', 'b/lid'])
    expect(out.labels).toEqual([{ ref: 'a', text: 'First' }, { ref: 'b/lid', text: 'Lid' }])
  })
})
