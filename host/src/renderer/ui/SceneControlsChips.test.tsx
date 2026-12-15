import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import type { Only } from '../state/onlyShown'
import { alternateSaid, asDrawn, controlChips, ControlsChips, onlyGone } from './SceneView'

const read = (html: string): string => plainText(html.replace(/<\/(li|span|button)>/g, ' ')).replace(/\s+/g, ' ').trim()
const AT = { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }
const chips = (of: string, controls: Parameters<typeof ControlsChips>[0]['controls'], ids = ['todo', 'ideas'], only: Only | null = null) =>
  renderToStaticMarkup(<ControlsChips of={of} ids={ids} controls={controls} only={only} onPress={() => {}} />)

describe('which alternate the list of parts says an own view is on', () => {
  const names = [{ name: 'flat', label: 'As printed' }]

  test('is the one that is drawn', () => {
    expect(alternateSaid([{ item: 'todo', name: 'flat', label: 'As printed' }], 'todo', 'flat', [], names)).toEqual({ item: 'todo', label: 'As printed' })
  })

  test('is the chosen one where it cannot be drawn, so that there is a way back from it', () => {
    expect(alternateSaid([], 'todo', 'flat', [{ id: 'todo' }], names)).toEqual({ item: 'todo', label: 'As printed' })
  })

  test('is none on the main content, one that cannot be drawn either, and none in a scene that is no own view', () => {
    expect(alternateSaid([], 'todo', null, [{ id: 'todo' }], names)).toBeUndefined()
    expect(alternateSaid([], 'todo', 'flat', [], names)).toBeUndefined()
    expect(alternateSaid([], null, null, [{ id: 'todo' }], names)).toBeUndefined()
  })
})

describe('the chips of scene controls', () => {
  test("say on an item's own scene what is done to it, one thing a chip, each with what takes that alone off", () => {
    expect(read(chips('todo', { todo: { clip: AT, offsets: {}, hidden: [] } }, ['todo']))).toBe('Cut Clear')
    const all = chips('todo', { todo: { clip: AT, offsets: { 'todo/title': [0, 0, 4] }, hidden: ['todo/body'] } }, ['todo'])
    expect(read(all)).toBe('Hidden Show all Cut Clear Moved apart Clear')
    expect(all).toContain('aria-label="Scene controls"')
    expect(all).toContain('aria-label="Show all that is hidden in todo"')
    expect(all).toContain('aria-label="Clear the cut of todo"')
    expect(all).toContain('aria-label="Clear the moves of todo"')
  })

  test('name the item in a scene of more than its own, and say all that is hidden in one chip', () => {
    const one = chips('assembly', { todo: { clip: AT, offsets: {}, hidden: ['todo/body'] }, ideas: { clip: null, offsets: { 'ideas/title': [1, 0, 0] }, hidden: [] } })
    expect(read(one)).toBe('Hidden in todo Show all Cut in todo Clear Moved apart in ideas Clear')
    const two = chips('assembly', { todo: { clip: null, offsets: {}, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/title'] } })
    expect(read(two)).toBe('Hidden in 2 items Show all')
    expect(two).toContain('aria-label="Show all that is hidden in 2 items"')
    // On an item's own view, what is hidden of another drawn there is in another item too.
    expect(read(chips('todo', { todo: { clip: null, offsets: {}, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/title'] } }))).toBe('Hidden in 2 items Show all')
  })

  test('while one thing is shown alone in the scene, say that alone of what is hidden, with Show all', () => {
    const controls = { todo: { clip: AT, offsets: {}, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/title', 'ideas/body'] } }
    const html = chips('assembly', controls, ['todo', 'ideas'], { scene: 'assembly', ref: 'todo/title', name: 'todo/title' })
    expect(read(html)).toBe('Only todo/title Show all Cut in todo Clear')
    expect(html).toContain('aria-label="Show all, and leave Only todo/title"')
    // Of another scene it is not this one's.
    expect(read(chips('todo', controls, ['todo'], { scene: 'assembly', ref: 'todo/title', name: 'todo/title' }))).toBe('Hidden Show all Cut Clear')
    // It is said where nothing is hidden too, as an item drawn alone hides none of the others' parts.
    expect(read(chips('assembly', {}, ['todo'], { scene: 'assembly', ref: 'todo', name: 'todo' }))).toBe('Only todo Show all')
  })

  test('say only the cut of an item drawn as an alternate, which nothing else is done to', () => {
    const all = { todo: { clip: AT, offsets: { 'todo/title': [0, 0, 4] as [number, number, number] }, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/body'] } }
    expect(read(chips('assembly', asDrawn(all, [{ item: 'todo' }, { item: 'box' }])))).toBe('Hidden in ideas Show all Cut in todo Clear')
    expect(asDrawn(all, [])).toEqual(all)
  })

  test('are not there for items with none, nor for one the scene does not draw', () => {
    expect(chips('assembly', {})).toBe('')
    expect(chips('todo', { ideas: { clip: AT, offsets: {}, hidden: [] } }, ['todo'])).toBe('')
    expect(chips('todo', { todo: { clip: null, offsets: { 'todo/title': [0, 0, 0] }, hidden: [] } }, ['todo'])).toBe('')
  })

  test('each take off what they say alone', () => {
    const controls = { todo: { clip: AT, offsets: { 'todo/title': [0, 0, 4] as [number, number, number] }, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/body'] } }
    expect(controlChips('assembly', ['todo', 'ideas', 'lid'], controls, null).map(({ words, does }) => [words, does])).toEqual([
      ['Hidden in 2 items', { hidden: ['todo', 'ideas'] }],
      ['Cut in todo', { clip: 'todo' }],
      ['Moved apart in todo', { offsets: 'todo' }]
    ])
    expect(controlChips('assembly', ['todo'], controls, { scene: 'assembly', ref: 'todo', name: 'todo' })[0]).toMatchObject({ words: 'Only todo', does: 'all' })
  })
})

describe('what is shown alone, once the scene has it no more', () => {
  const part = (ref: string) => ({ ref, item: ref.split('/')[0]!, name: ref.split('/')[1]!, above: [], covered: false })
  const status = (drawn: string[], over: { loading?: boolean; problems?: string[] } = {}) => ({
    drawn,
    loading: over.loading ?? false,
    problems: (over.problems ?? []).map((id) => ({ id, problem: 'It failed.' }))
  })
  const only = (ref: string) => ({ scene: 'assembly', ref, name: ref })

  test('is gone where a build landed without the part, or its item draws nothing now', () => {
    expect(onlyGone(only('todo/body'), ['todo'], status(['todo']), [part('todo/title')])).toBe(true)
    expect(onlyGone(only('todo/body'), ['todo'], status([], { problems: ['todo'] }), [])).toBe(true)
    expect(onlyGone(only('todo'), ['todo', 'ideas'], status(['ideas'], { problems: ['todo'] }), [])).toBe(true)
  })

  test('is gone where the scene has its item no more', () => {
    expect(onlyGone(only('todo/body'), ['ideas'], status(['ideas']), [part('ideas/body')])).toBe(true)
    expect(onlyGone(only('todo'), [], status([]), [])).toBe(true)
  })

  test('is not while the scene still reads it, nor where it is drawn', () => {
    expect(onlyGone(only('todo/body'), ['todo'], status([], { loading: true }), [])).toBe(false)
    expect(onlyGone(only('todo/body'), ['todo'], status([]), [])).toBe(false)
    expect(onlyGone(only('todo/body'), ['todo'], status(['todo']), [part('todo/body')])).toBe(false)
    expect(onlyGone(only('todo'), ['todo'], status(['todo']), [])).toBe(false)
    expect(onlyGone(only('todo'), ['todo'], status([], { loading: true }), [])).toBe(false)
    // Still drawn from a build before, it is there whatever else is said of it.
    expect(onlyGone(only('todo/body'), ['todo'], status(['todo'], { problems: ['todo'] }), [part('todo/body')])).toBe(false)
  })
})
