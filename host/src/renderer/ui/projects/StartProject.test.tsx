import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { ToolkitState } from '../../../shared/toolkits'
import { drive, elements, find, named } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { DropZone } from './DropZone'
import { NewName, StartProject, type StartProjectProps } from './StartProject'

const toolkit = (id: string, over: Partial<ToolkitState> = {}): ToolkitState =>
  ({ id, name: `Name of ${id}`, description: `About ${id}`, builtIn: true, status: 'loaded', readiness: { state: 'ready', checks: [] }, ...over }) as ToolkitState

const TOOLKITS = [
  toolkit('kit-a'),
  toolkit('kit-b', { readiness: { state: 'needs', checks: [] } }),
  toolkit('added', { builtIn: false }),
  toolkit('example'),
  toolkit('broken', { status: 'failed' })
]

const props = (over: Partial<StartProjectProps> = {}): StartProjectProps => ({ toolkits: TOOLKITS, busy: false, onPickParent: async () => null, onStart: () => {}, ...over })
const draw = (over: Partial<StartProjectProps> = {}): string => renderToStaticMarkup(<StartProject {...props(over)} />)
/** The toolkits as drawn, each with whether it is on. */
const toggles = (html: string): Array<[string, boolean]> => [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*data-toolkit="([^"]+)"/g)].map((m) => [m[2]!, m[1] === 'true'])
const startButton = (html: string): string => html.match(/<button[^>]*class="[^"]*start-go[^"]*"[^>]*>/)![0]
const field = (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props.className === 'molda-field start-words')
const type = (words: string) => (tree: Parameters<typeof find>[0]) => field(tree).props.onChange({ target: { value: words } })
/** A key pressed in the box of words, with what the box did of it. */
const key = (event: { key: string; shiftKey?: boolean; composing?: boolean }, kept: () => void = () => {}) => (tree: Parameters<typeof find>[0]) =>
  field(tree).props.onKeyDown({ ...event, nativeEvent: { isComposing: event.composing === true }, preventDefault: kept })
const press = (id: string) => (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props['data-toolkit'] === id).props.onClick()

describe('"What are you making?"', () => {
  test('asks it, with a field of at most an entry of words, and Start', () => {
    const html = draw()
    expect(html).toMatch(/<h1[^>]*>What are you making\?<\/h1>/)
    expect(html).toMatch(/<textarea[^>]*maxLength="2000"/)
    expect(plainText(html)).toContain('Start')
  })

  test('the words go in a box of three lines to start, which asks for more than a few of them', () => {
    const box = draw().match(/<textarea[^>]*>/)![0]
    expect(box).toContain('rows="3"')
    expect(box).toContain('placeholder="What is it, what does it have to do or fit, and what do you have already, such as sizes or parts?"')
  })

  test('Enter starts, and the box takes no new line of it', () => {
    const onPickParent = vi.fn(async () => null)
    const kept = vi.fn()
    drive(StartProject, props({ onPickParent }), [type('A lamp'), key({ key: 'Enter' }, kept)])
    expect(onPickParent).toHaveBeenCalledOnce()
    expect(kept).toHaveBeenCalledOnce()
    // With nothing to start yet, Enter does nothing at all.
    onPickParent.mockClear()
    kept.mockClear()
    drive(StartProject, props({ onPickParent }), [key({ key: 'Enter' }, kept)])
    expect(onPickParent).not.toHaveBeenCalled()
    expect(kept).toHaveBeenCalledOnce()
  })

  test('Shift+Enter is a new line, and so is left to the box, as is the Enter that ends a composed character', () => {
    const onPickParent = vi.fn(async () => null)
    const kept = vi.fn()
    drive(StartProject, props({ onPickParent }), [type('A lamp'), key({ key: 'Enter', shiftKey: true }, kept), key({ key: 'Enter', composing: true }, kept), key({ key: 'a' }, kept)])
    expect(onPickParent).not.toHaveBeenCalled()
    expect(kept).not.toHaveBeenCalled()
  })

  test('has a toggle for each loaded toolkit: on at first those that come with the app and are ready, but the one that is for development', () => {
    expect(toggles(draw())).toEqual([['kit-a', true], ['kit-b', false], ['added', false], ['example', false]])
    expect(plainText(draw())).toContain('Name of kit-a')
    expect(plainText(draw())).toContain('About kit-a')
  })

  test('one whose manifest says startsOff is off at first, waits for no check, and a press switches it on', () => {
    const quiet = props({ toolkits: [toolkit('kit-a'), toolkit('kit-c', { startsOff: true, readiness: { state: 'checking', checks: [] } })] })
    expect(toggles(draw(quiet))).toEqual([['kit-a', true], ['kit-c', false]])
    expect(startButton(drive(StartProject, quiet, [type('A lamp')]))).not.toContain('disabled')
    expect(toggles(drive(StartProject, quiet, [press('kit-c')]))).toEqual([['kit-a', true], ['kit-c', true]])
  })

  test('a press switches one, and what the person switched stays so whatever becomes ready', () => {
    const html = drive(StartProject, props(), [press('kit-a'), press('example')])
    expect(toggles(html)).toEqual([['kit-a', false], ['kit-b', false], ['added', false], ['example', true]])
  })

  test('Start is put by with no words', () => {
    expect(startButton(draw())).toContain('disabled')
    expect(startButton(drive(StartProject, props(), [type('   ')]))).toContain('disabled')
    expect(startButton(drive(StartProject, props(), [type('A lamp')]))).not.toContain('disabled')
    expect(startButton(drive(StartProject, props({ busy: true }), [type('A lamp')]))).toContain('disabled')
  })

  test('Start waits while a toolkit that would start on is still being checked, unless the person has switched it', () => {
    const checking = props({ toolkits: [toolkit('kit-a', { readiness: { state: 'checking', checks: [] } })] })
    const html = drive(StartProject, checking, [type('A lamp')])
    expect(startButton(html)).toContain('disabled')
    expect(plainText(html)).toContain('Checking the toolkits')
    expect(startButton(drive(StartProject, checking, [type('A lamp'), press('kit-a')]))).not.toContain('disabled')
    expect(startButton(drive(StartProject, props({ toolkits: null }), [type('A lamp')]))).toContain('disabled')
    // The one for development starts off whatever its checks say, so nothing waits for them.
    const dev = props({ toolkits: [toolkit('example', { readiness: { state: 'unknown', checks: [] } })] })
    expect(startButton(drive(StartProject, dev, [type('A lamp')]))).not.toContain('disabled')
  })

  test('Start asks where the folder goes', () => {
    const onPickParent = vi.fn(async () => null)
    const form = (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: () => {} })
    drive(StartProject, props({ onPickParent }), [type('A lamp'), form])
    expect(onPickParent).toHaveBeenCalledOnce()
    onPickParent.mockClear()
    drive(StartProject, props({ onPickParent }), [form])
    expect(onPickParent).not.toHaveBeenCalled()
  })

  test('holds the drop zone, and a way back only when there is somewhere to go back to', () => {
    let zone: unknown
    drive(StartProject, props(), [(tree) => (zone = elements(tree).find((one) => one.type === DropZone))])
    expect(zone).toBeDefined()
    expect(draw()).not.toContain('Back to your projects')
    expect(draw({ onBack: () => {} })).toContain('Back to your projects')
  })

  test('takes the focus only when the person asked for it: in a room with no project it is left where it is', () => {
    expect(draw()).not.toContain('autofocus')
    expect(draw({ onBack: () => {} })).toContain('autofocus')
  })

  test('has its outlines only to be seen', () => {
    expect(draw()).toMatch(/<svg[^>]*class="start-outline[^"]*"[^>]*aria-hidden="true"/)
  })
})

describe('the name of a new project', () => {
  const named_ = (over: Partial<Parameters<typeof NewName>[0]> = {}) => ({ parent: '/x/work', proposed: 'a-lamp', busy: false, onCreate: () => {}, onLeave: () => {}, ...over })

  test('is proposed, with where the folder goes', () => {
    const html = renderToStaticMarkup(<NewName {...named_()} />)
    expect(html).toContain('aria-label="Name of the new project"')
    expect(html).toContain('value="a-lamp"')
    expect(plainText(html)).toContain('/x/work')
    expect(html).toContain('>Create</button>')
    expect(html).toContain('>Cancel</button>')
  })

  test('is what the person makes it, and one that cannot be a folder is refused in words', () => {
    const onCreate = vi.fn()
    const field = (value: string) => (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props['aria-label'] === 'Name of the new project').props.onChange({ target: { value } })
    const send = (tree: Parameters<typeof find>[0]) => find(tree, (one) => typeof one.props.onSubmit === 'function').props.onSubmit({ preventDefault: () => {} })
    drive(NewName, named_({ onCreate }), [send])
    expect(onCreate).toHaveBeenCalledWith('a-lamp')
    onCreate.mockClear()
    const html = drive(NewName, named_({ onCreate }), [field('two words'), send])
    expect(plainText(html)).toContain('A name has only letters, digits')
    expect(onCreate).not.toHaveBeenCalled()
  })

  test('Cancel leaves it', () => {
    const onLeave = vi.fn()
    drive(NewName, named_({ onLeave }), [(tree) => named(tree, 'Cancel')?.props.onClick()])
    expect(onLeave).toHaveBeenCalled()
  })
})
