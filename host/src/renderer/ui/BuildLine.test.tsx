import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import { plainText } from '../../test/plainText'
import { BuiltWithHead, ItemBuild, StatusBuild, StatusLongBuilds } from './BuildLine'

const state: BuildState = { item: 'box', status: 'failed', number: 12, startedAt: '2026-03-01T10:00:00.000Z', seconds: 3, verdict: 'no model', stale: true }

describe('the build in the status line', () => {
  test('is a button that reads what there is to say', () => {
    const html = renderToStaticMarkup(<StatusBuild states={[state]} onOpen={() => {}} />)
    expect(html).toMatch(/<button[^>]*data-failed="true"[^>]*>box #12 failed<\/button>/)
    expect(renderToStaticMarkup(<StatusBuild states={[{ ...state, status: 'building' }]} onOpen={() => {}} />)).toMatch(/<button[^>]*>Building box #12<\/button>/)
  })

  test('has no button when there is nothing to say, and keeps its place so that what comes is announced', () => {
    const html = renderToStaticMarkup(<StatusBuild states={[]} onOpen={() => {}} />)
    expect(html).toContain('role="status"')
    expect(html).not.toContain('<button')
  })

  test('opens the item it is about', () => {
    const opened: string[] = []
    const wrapper = StatusBuild({ states: [state], onOpen: (item) => void opened.push(item) })
    ;(wrapper.props.children as { props: { onClick(): void } }).props.onClick()
    expect(opened).toEqual(['box'])
  })
})

/** The buttons in what a component answered. */
function buttons(node: ReactNode): Array<ReactElement<{ onClick(): void }>> {
  if (Array.isArray(node)) return node.flatMap((one) => buttons(one as ReactNode))
  const element = node as ReactElement<{ children?: ReactNode; onClick(): void }> | null | undefined
  if (!element?.props) return []
  return element.type === 'button' ? [element] : buttons(element.props.children)
}

describe('a long build in the status line', () => {
  const long: BuildState = {
    item: 's1',
    status: 'building',
    number: 3,
    startedAt: '2026-03-01T10:00:00.000Z',
    stale: false,
    long: true,
    progress: { line: 'solving', fraction: 0.5, since: '2026-03-01T10:00:00.000Z' }
  }
  const html = (states: BuildState[]): string => renderToStaticMarkup(<StatusLongBuilds states={states} onOpen={() => {}} onCancel={() => {}} />)

  test('reads what is built and its progress, with Cancel, in the look of a job', () => {
    const drawn = html([long, state])
    expect(plainText(drawn)).toContain('Building s1 #3')
    expect(plainText(drawn)).toContain('solving (50%)')
    expect(plainText(drawn)).not.toContain('box')
    expect(drawn).toMatch(/<button[^>]*class="status-job-cancel"[^>]*aria-label="Cancel the build of s1"[^>]*>Cancel<\/button>/)
  })

  test('one that has said nothing has Cancel all the same', () => {
    const { progress: _, ...silent } = long
    expect(html([silent])).not.toContain('status-job-line')
    expect(html([silent])).toContain('>Cancel</button>')
  })

  test('is not said a second time beside it', () => {
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[long]} onOpen={() => {}} />))).toBe('')
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[long, state]} onOpen={() => {}} />))).toContain('box #12 failed')
    // One that is cancelled and about to be built again is no build that runs: it has no Cancel, and is said as any.
    const again: BuildState = { item: 's1', status: 'cancelled', number: 3, stale: false }
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[again]} onOpen={() => {}} />))).toContain('Building s1 #3')
    expect(html([again])).not.toContain('<button')
  })

  test('with none there is nothing but its place', () => {
    expect(html([state])).toBe('<span class="status-jobs"></span>')
  })

  test('its name opens the item, and Cancel is for it', () => {
    const asked: string[] = []
    const wrapper = StatusLongBuilds({ states: [long], onOpen: (item) => void asked.push(`open ${item}`), onCancel: (item) => void asked.push(`cancel ${item}`) })
    for (const button of buttons(wrapper)) button.props.onClick()
    expect(asked).toEqual(['open s1', 'cancel s1'])
  })

  test('a build that is not long shows no progress and no Cancel there', () => {
    const { long: _, ...short } = long
    expect(html([short])).not.toContain('<button')
  })
})

describe('an item that is blocked, or waits for another', () => {
  const blocked: BuildState = { item: 'lid', status: 'idle', number: null, stale: false, blocked: 'Not built: box has no good build yet' }
  const waiting: BuildState = { item: 'lid', status: 'ok', number: 2, stale: false, waitsFor: ['box', 'rim'] }

  test('the status line says it, as no failure, behind what builds and what went wrong', () => {
    const html = renderToStaticMarkup(<StatusBuild states={[blocked]} onOpen={() => {}} />)
    expect(html).toMatch(/<button[^>]*data-failed="false"[^>]*>lid: Not built: box has no good build yet<\/button>/)
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[blocked, state]} onOpen={() => {}} />))).toContain('box #12 failed')
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[waiting]} onOpen={() => {}} />))).toContain('lid waits for box and rim')
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[waiting, { ...state, status: 'building' }]} onOpen={() => {}} />))).toContain('Building box #12')
    // One cancelled for what it waits for is not said to build.
    expect(plainText(renderToStaticMarkup(<StatusBuild states={[{ ...waiting, status: 'cancelled' }]} onOpen={() => {}} />))).toContain('lid waits for box and rim')
  })

  test("the Map's card says it in place of the last build", () => {
    const card = (one: BuildState): string => plainText(renderToStaticMarkup(<ItemBuild toolkit="Kit" state={one} onRebuild={() => {}} />))
    expect(card(blocked)).toContain('Not built: box has no good build yet')
    expect(card(waiting)).toContain('waits for box and rim')
  })
})

describe('an item whose newest good build an older toolkit made', () => {
  const old: BuildState = { item: 'box', status: 'ok', number: 4, stale: false, builtWith: '1.0.0' }
  const words = 'Built with Kit 1.0.0: Rebuild to bring it up to date'
  const card = (one: BuildState): string => renderToStaticMarkup(<ItemBuild toolkit="Kit" state={one} onRebuild={() => {}} />)
  const head = (one: BuildState | undefined): string => renderToStaticMarkup(<BuiltWithHead toolkit="Kit" state={one} onRebuild={() => {}} />)

  test("is said on the Map's card, after the last build and its Rebuild", () => {
    const html = card(old)
    expect(plainText(html)).toContain(words)
    expect(html.indexOf('aria-label="Rebuild box"')).toBeLessThan(html.indexOf('Built with'))
    expect(html.match(/<button/g)).toHaveLength(1)
  })

  test("is said at the head of the item's page, with a Rebuild beside it", () => {
    const html = head(old)
    expect(plainText(html)).toContain(words)
    expect(html).toMatch(/<button[^>]*aria-label="Rebuild box"[^>]*>Rebuild<\/button>/)
    let asked = 0
    for (const button of buttons(BuiltWithHead({ toolkit: 'Kit', state: old, onRebuild: () => void asked++ }))) button.props.onClick()
    expect(asked).toBe(1)
  })

  test('is said of no other item', () => {
    const { builtWith: _, ...current } = old
    expect(card(current)).not.toContain('Built with')
    expect(head(current)).toBe('')
    expect(head(undefined)).toBe('')
  })
})

describe('an item that waits to be asked and is behind what it reads', () => {
  const behind: BuildState = { item: 'study', status: 'ok', number: 2, stale: false, behind: ['body', 'wing'] }
  const words = 'Out of date: body and wing built since.'
  const card = (one: BuildState): string => renderToStaticMarkup(<ItemBuild toolkit="Kit" state={one} onRebuild={() => {}} />)
  const head = (one: BuildState | undefined): string => renderToStaticMarkup(<BuiltWithHead toolkit="Kit" state={one} onRebuild={() => {}} />)

  test('the card says Out of date with Rebuild', () => {
    const html = card(behind)
    expect(plainText(html)).toContain(words)
    expect(html.indexOf('aria-label="Rebuild study"')).toBeLessThan(html.indexOf('Out of date'))
    expect(html.match(/<button/g)).toHaveLength(1)
  })

  test("the head of the item's page says it, with a Rebuild beside it", () => {
    const html = head(behind)
    expect(plainText(html)).toContain(words)
    expect(html.match(/<button[^>]*aria-label="Rebuild study"[^>]*>Rebuild<\/button>/g)).toHaveLength(1)
    let asked = 0
    for (const button of buttons(BuiltWithHead({ toolkit: 'Kit', state: behind, onRebuild: () => void asked++ }))) button.props.onClick()
    expect(asked).toBe(1)
  })

  test('with an older toolkit too, both are said over one Rebuild', () => {
    const html = head({ ...behind, builtWith: '1.0.0' })
    expect(plainText(html)).toContain('Built with Kit 1.0.0: Rebuild to bring it up to date')
    expect(plainText(html)).toContain(words)
    expect(html.match(/<button/g)).toHaveLength(1)
  })

  test('is said of no other item', () => {
    const { behind: _, ...current } = behind
    expect(card(current)).not.toContain('Out of date')
    expect(head(current)).toBe('')
  })
})

describe("an item's last build in the Map", () => {
  test('reads the counts of one made with errors, as the status line does', () => {
    const badly: BuildState = { ...state, status: 'ok', stale: false, counts: { error: 3, warning: 1, info: 0 } }
    expect(plainText(renderToStaticMarkup(<ItemBuild toolkit="Kit" state={badly} onRebuild={() => {}} />))).toContain('#12 made, 3 errors, 1 warning')
    expect(renderToStaticMarkup(<StatusBuild states={[badly]} onOpen={() => {}} />)).toMatch(/<button[^>]*>box #12 made, 3 errors, 1 warning<\/button>/)
  })

  test('reads what came of it, with "Rebuild"', () => {
    const html = renderToStaticMarkup(<ItemBuild toolkit="Kit" state={state} onRebuild={() => {}} />)
    expect(plainText(html)).toContain('#12 failed: no model')
    expect(html).toMatch(/<button[^>]*aria-label="Rebuild box"[^>]*>Rebuild<\/button>/)
  })
})
