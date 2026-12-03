import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { drive, find } from '../../../test/drive'
import { LinkWords, type LinkWordsProps } from './LinkWords'

const NEW = { id: 'lever-board:new', a: 'lever', b: 'board', says: '' }
const OLD = { id: 'lever-board', a: 'lever', b: 'board', says: 'turns' }
const props = (over: Partial<LinkWordsProps> = {}): LinkWordsProps => ({ link: NEW, fresh: true, onKeep: () => {}, onDone: () => {}, ...over })
const field = (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props['aria-label'] === 'What lever does to board')
const typed = (value: string) => (tree: Parameters<typeof find>[0]) => field(tree).props.onChange({ currentTarget: { value } })
const key = (name: string) => (tree: Parameters<typeof find>[0]) => field(tree).props.onKeyDown({ key: name, preventDefault: () => {}, stopPropagation: () => {} })
const blur = (tree: Parameters<typeof find>[0]): void => field(tree).props.onBlur()
/** Lets what was asked of main be answered. */
const settled = (): Promise<void> => new Promise((done) => setTimeout(done))

/** What was asked to be written, and how the field ended: whether by a key, and whether anything was kept. */
async function typedAndEnded(over: Partial<LinkWordsProps>, steps: Array<(tree: Parameters<typeof find>[0]) => void>) {
  const onKeep = vi.fn(async () => {})
  const onDone = vi.fn()
  drive(LinkWords, props({ onKeep, onDone, ...over }), steps)
  await settled()
  return { kept: onKeep.mock.calls, done: onDone.mock.calls }
}

afterEach(() => vi.unstubAllGlobals())

describe('the words of a new link, typed on its tag before there is any link', () => {
  test('the tag names its two items, has a field of 40 characters and says that Escape cancels the link', () => {
    const html = renderToStaticMarkup(<LinkWords {...props()} />)
    expect(html).toMatch(/class="molda-tag map-link map-link-naming" data-link="lever-board:new"/)
    expect(html).toMatch(/<input[^>]*aria-label="What lever does to board"[^>]*>/)
    expect(html).toContain('maxLength="40"')
    expect(html).toContain('Enter makes it. Escape cancels the link.')
  })

  test('Enter with words asks for them, trimmed, and gives the keys to the tag', async () => {
    expect(await typedAndEnded({}, [typed(' sends the angle to '), key('Enter')])).toEqual({ kept: [['sends the angle to']], done: [[true, true]] })
  })

  test.each([
    ['Escape, whatever was typed', [typed('holds'), key('Escape')], true],
    ['Enter with nothing but blanks', [typed('  '), key('Enter')], true],
    ['leaving the field with nothing typed', [blur], false]
  ])('%s writes nothing, and the link is dropped', async (_what, steps, byKeys) => {
    expect(await typedAndEnded({}, steps)).toEqual({ kept: [], done: [[byKeys, false]] })
  })

  test('leaving the field with words typed asks for them, and does not take the keys back', async () => {
    expect(await typedAndEnded({}, [typed('holds'), blur])).toEqual({ kept: [['holds']], done: [[false, true]] })
  })

  test('words main refuses stay in the field, with why', async () => {
    const onDone = vi.fn()
    drive(LinkWords, props({ onKeep: async () => Promise.reject(new Error('molda.json is not written')), onDone }), [typed('holds'), key('Enter')])
    await settled()
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe('the words of a link that is there, edited on its tag', () => {
  const edit = { link: OLD, fresh: false }

  test('the field holds the words it has, and the tag says what the keys do', () => {
    const html = renderToStaticMarkup(<LinkWords {...props(edit)} />)
    expect(html).toMatch(/<input[^>]*value="turns"/)
    expect(html).toContain('Enter keeps it. Esc leaves it as it was.')
  })

  test('Enter with other words asks for them', async () => {
    expect(await typedAndEnded(edit, [typed('holds'), key('Enter')])).toEqual({ kept: [['holds']], done: [[true, true]] })
  })

  test.each([
    ['Escape', [typed('holds'), key('Escape')], true],
    ['Enter with the words it has', [key('Enter')], true],
    ['Enter with nothing, since a link keeps words', [typed(''), key('Enter')], true],
    ['leaving the field as it was', [blur], false]
  ])('%s writes nothing, and the link is as it was', async (_what, steps, byKeys) => {
    expect(await typedAndEnded(edit, steps)).toEqual({ kept: [], done: [[byKeys, false]] })
  })
})
