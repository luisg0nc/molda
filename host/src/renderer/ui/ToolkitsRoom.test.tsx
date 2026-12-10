import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ToolkitState } from '../../shared/toolkits'
import { plainText } from '../../test/plainText'
import { ToolkitsRoom, type ToolkitsRoomProps } from './ToolkitsRoom'

afterEach(() => vi.unstubAllGlobals())

const nothing = (): void => {}
/** The question before a toolkit is added. */
const ASKED = { ask: 1, id: 'kit', name: 'Kit', version: '2.0.1', from: '/tmp/kits/kit', bytes: 12 }
const draw = (over: Partial<ToolkitsRoomProps> = {}): string =>
  renderToStaticMarkup(<ToolkitsRoom toolkits={[]} claude={true} adding={false} downloading={null} onCancelDownload={nothing} problem={null} asked={null} onCheck={nothing} onRemove={nothing} onRemoveOther={nothing} onAction={nothing} onCancelAction={nothing} onAdd={nothing} onAnswer={nothing} {...over} />)

const toolkit = (over: Partial<ToolkitState> = {}): ToolkitState => ({
  id: 'sample', name: 'Sample', version: '1.2.0', description: 'Shows what a toolkit can do', dir: '/tmp/kits/sample', builtIn: true, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [],
  readiness: { state: 'ready', checks: [{ id: 'a', label: 'A is here', ok: true, found: 'v22.1.0' }] },
  ...over
})

/** The markup of each row: MOLDA's, then one for each toolkit. */
const rows = (html: string): string[] => html.split(/<li class="[^"]*\btoolkit-row"/).slice(1)
const rowOf = (over: Partial<ToolkitState>, others: ToolkitState[] = []): string => rows(draw({ toolkits: [toolkit(over), ...others] }))[1]!
/** What a row reads, a line for each block of it. */
const lines = (markup: string): string[] =>
  plainText(markup.replace(/<\/(p|h2|div|li|button|summary)>/g, '\n').replace(/^[^>]*>/, '')).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)

describe('a toolkit in the room', () => {
  test('one whose only missing check is optional is Ready, and shows it as missing, with its fix and action', () => {
    const index = { id: 'index', label: 'The index is not made', ok: false, optional: true as const, fix: 'Make it.', action: { id: 'make', label: 'Make the index' } }
    const markup = rowOf({ readiness: { state: 'ready', checks: [index] } })
    const read = lines(markup)
    expect(read).toContain('Ready')
    expect(read).toContain('✗ The index is not made')
    expect(read).toContain('Make it.')
    expect(read).toContain('Make the index')
    expect(read.join('\n')).not.toContain('✓')
  })

  test('what a toolkit needs is counted without the optional checks that fail', () => {
    const checks = [{ id: 'a', label: 'A is not here', ok: false }, { id: 'b', label: 'B is not here', ok: false, optional: true as const }]
    expect(lines(rowOf({ readiness: { state: 'needs', checks } }))).toContain('Needs 1 thing')
  })

  test('a ready toolkit shows Ready, its checks with what was found, and what it brings', () => {
    const read = lines(rowOf({ agents: [{ name: 'counter', description: 'Counts', model: 'haiku' }, { name: 'sorter', description: 'Sorts', model: 'sonnet' }] }))
    for (const line of ['Sample', '1.2.0', 'Ready', 'Shows what a toolkit can do', '✓ A is here v22.1.0', 'Brings: Note', 'Sub-agents: counter (haiku), sorter (sonnet)']) {
      expect(read.join('\n')).toContain(line)
    }
    expect(read).toContain('✓ A is here v22.1.0')
  })

  test('one that brings no kind of item and no sub-agent has neither line', () => {
    const read = lines(rowOf({ items: [] })).join('\n')
    expect(read).not.toContain('Brings')
    expect(read).not.toContain('Sub-agents')
  })

  test('a sub-agent file that was refused has its problem line', () => {
    expect(lines(rowOf({ agentProblems: ['odd.md: model is missing'] }))).toContain('odd.md: model is missing')
  })

  test('one failed check reads "Needs 1 thing" and shows the fix; two read "Needs 2 things"', () => {
    const passed = { id: 'a', label: 'A is here', ok: true }
    const missing = { id: 'b', label: 'B was not found', ok: false, fix: 'Install B.' }
    const one = lines(rowOf({ readiness: { state: 'needs', checks: [passed, missing] } }))
    expect(one).toContain('Needs 1 thing')
    const at = one.indexOf('✗ B was not found')
    expect(at).toBeGreaterThan(-1)
    // Under it, the way to the fix, and the fix.
    expect(one.slice(at + 1, at + 3)).toEqual(['How to fix it', 'Install B.'])
    expect(one).toContain('✓ A is here')
    const two = lines(rowOf({ readiness: { state: 'needs', checks: [missing, { id: 'c', label: 'C was not found', ok: false }] } }))
    expect(two).toContain('Needs 2 things')
    expect(two).toContain('✗ C was not found')
  })

  test.each([
    ['unknown', 'Checking'],
    ['checking', 'Checking'],
    ['no-answer', 'Did not answer']
  ] as const)('readiness %s reads "%s"', (state, words) => {
    expect(lines(rowOf({ readiness: { state, checks: [] } }))).toContain(words)
  })

  test('a failed toolkit shows "Did not load" and its problem; a blocked one "Needs a"', () => {
    const failed = lines(rowOf({ status: 'failed', problem: 'main.mjs is not there', readiness: { state: 'unknown', checks: [] } }))
    expect(failed).toContain('Did not load')
    expect(failed).toContain('main.mjs is not there')
    expect(failed).not.toContain('Check again')

    const blocked = lines(rowOf({ status: 'blocked', problem: 'needs a, which did not load', dependsOn: ['a', 'base'] }, [toolkit({ id: 'base', name: 'Base' })]))
    expect(blocked).toContain('Needs a')
    expect(blocked).toContain('needs a, which did not load')

    expect(lines(rowOf({ status: 'blocked', dependsOn: ['a', 'b'] }))).toContain('Needs a and b')
  })

  test('a built-in toolkit has no Remove; an added one has', () => {
    expect(rowOf({ builtIn: true })).not.toContain('>Remove</button>')
    expect(rowOf({ builtIn: false })).toContain('>Remove</button>')
    expect(rowOf({ builtIn: false, status: 'failed' })).toContain('>Remove</button>')
    expect(rowOf({ builtIn: true })).toContain('>Check again</button>')
  })
})

describe('a toolkit of which there is more than one', () => {
  const why = '1.0.0 came with MOLDA; 1.1.0, added, is in use'
  const others = [{ version: '1.0.0', builtIn: true, dir: '/tmp/kits/sample', why }]
  const added = (version: string, said = 'a'): NonNullable<ToolkitState['others']>[number] => ({ version, builtIn: false, dir: `/tmp/added/sample-${version}`, why: said })
  const buttons = (markup: string): string[] => [...markup.matchAll(/<button[^>]*>/g)].map(([tag]) => /aria-label="([^"]*)"/.exec(tag)?.[1]).filter((name) => name !== undefined)

  test('the row says which is in use and that another is there, with why', () => {
    const row = rowOf({ version: '1.1.0', builtIn: false, others })
    expect(lines(row)).toContain('In use: 1.1.0, added')
    expect(lines(row)).toContain('Also here: 1.0.0, came with MOLDA')
    expect(lines(row)).toContain(why)
  })

  test('an added one that is not in use has a Remove of its own, named by its version; one that came with MOLDA has none', () => {
    const row = rowOf({ builtIn: true, others: [added('1.1.0', '1.1.0 was added; 1.2.0, which came with MOLDA, is in use')] })
    expect(buttons(row)).toEqual(['Remove Sample 1.1.0, which is not in use'])
    expect(lines(row)).toContain('1.1.0 was added; 1.2.0, which came with MOLDA, is in use')
    // The one in use came with MOLDA, so the row has no Remove for it.
    expect(row.match(/>Remove<\/button>/g)).toHaveLength(1)
    expect(rowOf({ version: '1.1.0', builtIn: false, others }).match(/>Remove<\/button>/g)).toHaveLength(1)
    expect(buttons(rowOf({ version: '1.1.0', builtIn: false, others }))).toEqual([])
  })

  test('each other has a line of its own, and the one in use may be the one that came with MOLDA', () => {
    const read = lines(rowOf({ version: '1.2.0', others: [added('1.1.0', 'a'), added('1.0.0', 'b')] }))
    expect(read).toContain('In use: 1.2.0, came with MOLDA')
    expect(read).toContain('Also here: 1.1.0, added')
    expect(read).toContain('Also here: 1.0.0, added')
  })

  test('none is said to be in use where the one listed did not load', () => {
    const read = lines(rowOf({ status: 'failed', problem: 'main.mjs is not there', others }))
    expect(read.join('\n')).not.toContain('In use')
    expect(read).toContain('Also here: 1.0.0, came with MOLDA')
  })

  test('a toolkit of which there is one says neither', () => {
    const read = lines(rowOf({})).join('\n')
    expect(read).not.toContain('In use')
    expect(read).not.toContain('Also here')
  })
})

/** The markup of the check with this label. */
const checkOf = (html: string, label: string): string => html.split('<li ').find((part) => part.includes(label))!.split('</li>')[0]!

describe('how hard a failed check reads', () => {
  const passed = { id: 'a', label: 'A is here', ok: true }
  const required = { id: 'b', label: 'B is not here', ok: false, fix: 'Install B.' }
  const optional = { id: 'c', label: 'C is not here', ok: false, optional: true as const, fix: 'Install C.' }
  const html = rowOf({ readiness: { state: 'needs', checks: [passed, required, optional] } })

  test('an optional one that failed has the warn tone and says it is optional; a required one has the fail tone', () => {
    expect(checkOf(html, 'C is not here')).toContain('data-tone="warn"')
    expect(lines(html)).toContain('Optional')
    expect(checkOf(html, 'B is not here')).toContain('data-tone="fail"')
    expect(checkOf(html, 'B is not here')).not.toContain('Optional')
    expect(checkOf(html, 'A is here')).toContain('data-tone="ok"')
  })

  test('how to fix a required one is behind "How to fix it", closed; an optional one says its fix outright', () => {
    expect(checkOf(html, 'B is not here')).toMatch(/<details[^>]*><summary[^>]*>How to fix it<\/summary>.*Install B\./)
    expect(checkOf(html, 'B is not here')).not.toMatch(/<details[^>]* open/)
    expect(checkOf(html, 'C is not here')).not.toContain('<details')
    expect(checkOf(html, 'C is not here')).toContain('Install C.')
  })
})

describe('a toolkit that is not set up yet', () => {
  const make = { id: 'make', label: 'Make it now' }
  const tool = { id: 't', label: 'The tool', ok: true }
  const base = { id: 'base', label: 'The base is not made', ok: false, setup: true as const, fix: 'It takes a while.', action: make }
  const second = { id: 'second', label: 'The second cannot be judged', ok: false, waitsFor: 'base', fix: 'Not this.', action: { id: 'other', label: 'Not this button' } }
  const third = { id: 'third', label: 'The third cannot be judged', ok: false, optional: true as const, waitsFor: 'second' }
  const checks = [tool, second, base, third]
  const html = rowOf({ readiness: { state: 'needs', checks } })

  test('says so, wants the person, and counts nothing it needs', () => {
    expect(lines(html)).toContain('Not set up yet')
    expect(lines(html).join('\n')).not.toMatch(/Needs \d/)
    expect(draw({ toolkits: [toolkit({ readiness: { state: 'needs', checks } })] })).toContain('molda-tag molda-tag-waiting toolkit-row')
  })

  test('has its setup step first, as a step and no failure: no cross, the fix outright and the button', () => {
    const read = lines(html)
    const at = read.indexOf('○ The base is not made')
    expect(at).toBeGreaterThan(-1)
    expect(read.slice(at + 1, at + 3)).toEqual(['It takes a while.', 'Make it now'])
    expect(at).toBeLessThan(read.indexOf('✓ The tool'))
    expect(read.join('\n')).not.toContain('✗')
    expect(checkOf(html, 'The base is not made')).toContain('data-tone="setup"')
    expect(checkOf(html, 'The base is not made')).not.toContain('<details')
  })

  test('shows a waiting check muted, with what it waits for, and no cross, fix or button', () => {
    for (const [label, target] of [['The second cannot be judged', 'The base is not made'], ['The third cannot be judged', 'The second cannot be judged']]) {
      const markup = html.split('<li ').find((part) => part.includes(`· ${label}`))!.split('</li>')[0]!
      expect(markup).toContain('data-tone="wait"')
      expect(plainText(`<li ${markup}`).replace(/\s+/g, ' ')).toContain(`Waits for ${target}`)
      for (const never of ['✗', '<button', '<details', 'toolkit-fix', 'Optional']) expect(markup).not.toContain(never)
    }
    expect(html).not.toContain('Not this')
  })

  test('is shown failed, as before, where one required failure is no setup step', () => {
    const real = { id: 'real', label: 'The real one is broken', ok: false, fix: 'Mend it.' }
    const markup = rowOf({ readiness: { state: 'needs', checks: [tool, real, base, second] } })
    const read = lines(markup)
    expect(read).toContain('Needs 2 things')
    expect(read).not.toContain('Not set up yet')
    expect(read).toContain('✗ The real one is broken')
    expect(read).toContain('✗ The base is not made')
    expect(read.indexOf('✗ The real one is broken')).toBeLessThan(read.indexOf('✗ The base is not made'))
    expect(read).toContain('How to fix it')
    expect(read).toContain('· The second cannot be judged')
  })

  test('"Needs N" does not count the checks that wait', () => {
    const real = { id: 'real', label: 'The real one is broken', ok: false }
    const waits = (id: string) => ({ id, label: id, ok: false, waitsFor: 'real' })
    expect(lines(rowOf({ readiness: { state: 'needs', checks: [real, waits('one'), waits('two')] } }))).toContain('Needs 1 thing')
  })

  test('counts the optional check a required one waits for, which is what it needs', () => {
    const end = { id: 'end', label: 'The end', ok: false, optional: true as const }
    expect(lines(rowOf({ readiness: { state: 'needs', checks: [end, { id: 'one', label: 'One', ok: false, waitsFor: 'end' }] } }))).toContain('Needs 1 thing')
  })

  test('keeps its steps as steps while its checks run again', () => {
    expect(lines(rowOf({ readiness: { state: 'checking', checks } }))).toContain('○ The base is not made')
  })
})

describe('a toolkit as a tag', () => {
  test('the one the room was asked to show at can take the focus, and no other', () => {
    const html = draw({ toolkits: [toolkit(), toolkit({ id: 'other', name: 'Other' })], at: 'other' })
    expect(html).toMatch(/<li class="molda-tag toolkit-row" data-toolkit="other" tabindex="-1">/)
    expect(html).toMatch(/<li class="molda-tag toolkit-row" data-toolkit="sample">/)
  })

  test('wants the person when it needs a thing, has failed when it did not load, and is plain when ready', () => {
    const tagOf = (over: Partial<ToolkitState>): string => draw({ toolkits: [toolkit(over)] }).match(/<li class="([^"]*)" data-toolkit="sample"/)![1]!
    expect(tagOf({})).toBe('molda-tag toolkit-row')
    expect(tagOf({ readiness: { state: 'needs', checks: [] } })).toBe('molda-tag molda-tag-waiting toolkit-row')
    expect(tagOf({ status: 'failed' })).toBe('molda-tag molda-tag-failed toolkit-row')
  })

  test('says what it depends on, and whether each of those is loaded', () => {
    const read = lines(rowOf({ status: 'blocked', dependsOn: ['base', 'gone'] }, [toolkit({ id: 'base', name: 'Base' })]))
    expect(read).toContain('Depends on')
    expect(read).toContain('Base Loaded')
    expect(read).toContain('gone Not loaded')
    expect(lines(rowOf({ readiness: { state: 'ready', checks: [] } }))).not.toContain('Depends on')
  })
})

describe("a check's action", () => {
  const make = { id: 'b', label: 'Not made yet', ok: false, fix: 'Make it.', action: { id: 'make', label: 'Make it now' } }
  const other = { id: 'c', label: 'No model', ok: false, action: { id: 'fetch', label: 'Fetch it' } }
  const needing = (action?: ToolkitState['action']) => rowOf({ readiness: { state: 'needs', checks: [make, other] }, ...(action ? { action } : {}) })
  const button = (html: string, words: string): string => html.match(new RegExp(`<button[^>]*>${words}</button>`))?.[0] ?? ''

  test('is a button under its check', () => {
    const read = lines(needing())
    expect(read.indexOf('Make it now')).toBe(read.indexOf('Make it.') + 1)
    expect(read).toContain('Fetch it')
    expect(read).not.toContain('Cancel')
    expect(button(needing(), 'Make it now')).not.toContain('disabled')
  })

  test('reads "Working…" while it runs, with its lines under it and Cancel, and no other can be pressed', () => {
    const html = needing({ id: 'make', check: 'b', running: true, said: 2, lines: ['Fetching', 'Unpacking <it>'] })
    expect(button(html, 'Working…')).toContain('disabled')
    expect(html).not.toContain('>Make it now</button>')
    expect(button(html, 'Cancel')).not.toBe('')
    expect(button(html, 'Fetch it')).toContain('disabled')
    expect(plainText(html)).toContain('Fetching')
    expect(html).toContain('Unpacking &lt;it&gt;')
    const read = lines(html)
    expect(read.findIndex((line) => line.includes('Fetching'))).toBeLessThan(read.indexOf('✗ No model'))
  })

  test('keeps what was said once it has ended, with the button as it was', () => {
    const html = needing({ id: 'make', check: 'b', running: false, said: 1, lines: ['It failed: no network'] })
    expect(button(html, 'Make it now')).not.toContain('disabled')
    expect(plainText(html)).toContain('It failed: no network')
    expect(html).not.toContain('>Cancel</button>')
  })

  test('says what it said under its check also when that check is ok and offers it no more', () => {
    const html = rowOf({ readiness: { state: 'ready', checks: [{ id: 'b', label: 'Made', ok: true }] }, action: { id: 'make', check: 'b', running: false, said: 1, lines: ['Done'] } })
    expect(plainText(html)).toContain('Done')
    expect(html).not.toContain('>Make it now</button>')
  })

  test('is offered on a check that is ok too, under its label, while the toolkit reads Ready', () => {
    const stale = { id: 'b', label: 'Made, but for an older version', ok: true, found: 'v2', action: { id: 'make', label: 'Make it now' } }
    const html = rowOf({ readiness: { state: 'ready', checks: [stale] } })
    const read = lines(html)
    expect(read).toContain('Ready')
    expect(read.indexOf('Make it now')).toBe(read.indexOf('✓ Made, but for an older version v2') + 1)
    expect(button(html, 'Make it now')).not.toContain('disabled')
  })

  test('cannot be pressed while the checks run', () => {
    const html = rowOf({ readiness: { state: 'checking', checks: [make] } })
    expect(button(html, 'Make it now')).toContain('disabled')
  })
})

describe('the room', () => {
  test('has the MOLDA row first, then one for each toolkit as main lists them', () => {
    const all = rows(draw({ toolkits: [toolkit(), toolkit({ id: 'zed', name: 'Zed' })] }))
    expect(all.map((row) => lines(row)[0])).toEqual(['MOLDA', 'Sample', 'Zed'])
    expect(lines(all[0]!)).toContain('Claude Code is ready')
    expect(rows(draw({ toolkits: null }))).toHaveLength(1)
  })

  test('the MOLDA row says when Claude Code was not found', () => {
    expect(lines(rows(draw({ claude: false }))[0]!)).toContain('Claude Code was not found: install it, then start MOLDA again')
    expect(lines(rows(draw({ claude: null }))[0]!)).toContain('Checking')
  })

  test('has "Add a toolkit" with the trust line under the list, and why the last one was not added', () => {
    const html = draw()
    expect(html).toContain('>Add a toolkit</button>')
    expect(plainText(html)).toContain('A toolkit runs code on this computer, as an editor extension does. Add one only if you trust who made it.')
    expect(html).not.toContain('role="alert"')
    expect(draw({ problem: 'There is no toolkit.json in this folder.' })).toMatch(/role="alert"[^>]*>There is no toolkit\.json in this folder\./)
    expect(draw({ adding: true })).toMatch(/<button[^>]*disabled=""[^>]*>Add a toolkit<\/button>/)
  })

  test('asks before a toolkit is added, in these words, in the page itself', () => {
    // What the question reads of the page it is drawn in.
    vi.stubGlobal('document', { activeElement: null, body: null })
    vi.stubGlobal('HTMLElement', class {})
    const html = draw({ asked: ASKED })
    expect(html).toContain('role="alertdialog"')
    expect(html).toMatch(/<h3[^>]*>(<span [^>]*><\/span>)?Add Kit 2\.0\.1\?<\/h3>/)
    const dialog = html.split('role="alertdialog"')[1]!
    expect(plainText(`<${dialog}`)).toContain('A toolkit runs code on this computer, as an editor extension does. Add one only if you trust who made it.')
    expect([...dialog.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(['Cancel', 'Add'])
  })
})

test("a loaded toolkit whose UI did not load says that its views did not, and why", () => {
  const failed = rowOf({ ui: { state: 'failed', problem: 'did not finish loading in 10 s' } })
  expect(plainText(failed)).toContain('Its views did not load: did not finish loading in 10 s')
  // Its tools and checks are as they were.
  expect(plainText(failed)).toContain('Ready')
  for (const ui of [undefined, { state: 'loaded' as const }]) expect(rowOf({ ui })).not.toContain('Its views did not load')
})

describe("a toolkit's logo in the room", () => {
  /** What the question reads of the page it is drawn in. */
  const inAPage = (): void => {
    vi.stubGlobal('document', { activeElement: null, body: null })
    vi.stubGlobal('HTMLElement', class {})
  }

  const icon = { id: 'sample', stamp: 2, light: 'mark.svg', small: { light: 'small.svg' } }

  test('is on its tag, large, beside its name', () => {
    const markup = rowOf({ icon })
    expect(markup).toMatch(/<img class="toolkit-logo" alt="" [^>]*src="molda-toolkit:\/\/sample\/mark\.svg\?v=2"[^>]*\/><h2 class="toolkit-name">Sample<\/h2>/)
  })

  test('is drawn as it is for one that failed to load: not tinted, and no mark of its state', () => {
    const failed = rowOf({ icon, status: 'failed', problem: 'no luck' })
    expect(/<img [^>]*>/.exec(failed)![0]).toBe(/<img [^>]*>/.exec(rowOf({ icon }))![0])
  })

  test('of one with none is its initial', () => {
    expect(rowOf({})).toMatch(/<span class="toolkit-logo toolkit-logo-neutral" data-initial="S" [^>]*><\/span><h2 class="toolkit-name">Sample<\/h2>/)
  })

  test('each thing left out of its manifest is said as a warning, and it stands as it would', () => {
    const read = lines(rowOf({ manifestWarnings: ['icon.light: mark.svg is not there', 'colour is not known to this MOLDA and is left out'] }))
    expect(read).toContain('Warning: icon.light: mark.svg is not there')
    expect(read).toContain('Warning: colour is not known to this MOLDA and is left out')
    expect(read).toContain('Ready')
  })

  test('is in the question before one is added, beside its name', () => {
    inAPage()
    const html = draw({ asked: { ...ASKED, icon: { id: 'kit', stamp: 5, light: 'mark.svg' } } })
    expect(html).toMatch(/<h3 class="confirm-title"[^>]*><img class="toolkit-logo" alt="" [^>]*src="molda-toolkit:\/\/kit\/mark\.svg\?v=5"[^>]*\/>Add Kit 2\.0\.1\?<\/h3>/)
  })

  // Adding destroys nothing, so its yes is not the red of a confirm that does.
  test('the yes of that question is in ink', () => {
    inAPage()
    const html = draw({ asked: ASKED })
    expect(html).toMatch(/<button[^>]*class="molda-button molda-button-ink"[^>]*>Add<\/button>/)
    expect(html).not.toContain('confirm-accept')
  })

  test('of the one asked about with none is its initial', () => {
    inAPage()
    expect(draw({ asked: ASKED })).toMatch(/<h3 class="confirm-title"[^>]*><span class="toolkit-logo toolkit-logo-neutral" data-initial="K"/)
  })
})

describe('where its engine runs (SDK 1.2)', () => {
  const offering = (engine: Partial<NonNullable<ToolkitState['engine']>> = {}): Partial<ToolkitState> => ({
    engine: { offers: true, where: 'native', runtime: 'docker', ...engine }
  })
  const radio = (markup: string, label: string): string => markup.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? ''

  test('there is no choice where the manifest offers no container for this computer', () => {
    expect(lines(rowOf({})).join('\n')).not.toContain('engine runs')
    expect(lines(rowOf({ engine: { offers: false, where: 'native', runtime: 'docker' } })).join('\n')).not.toContain('engine runs')
  })

  test('where it offers one: on this computer or in a container, the one chosen checked, with the runtime and the size', () => {
    const markup = rowOf({ ...offering({ megabytes: 1200 }) })
    const read = lines(markup).join('\n')
    expect(markup).toContain('Where Sample&#x27;s engine runs')
    expect(read).toContain('On this computer')
    expect(read).toContain('In a container')
    expect(read).toContain('With Docker. Its image is about 1,200 MB to download.')
    expect(radio(markup, 'On this computer')).toContain('checked')
    expect(radio(markup, 'In a container')).not.toContain('checked')
    expect(radio(markup, 'In a container')).not.toContain('disabled')
  })

  test('chosen, the container is checked, and with no size none is said', () => {
    const markup = rowOf({ ...offering({ where: 'container', runtime: 'podman' }) })
    expect(radio(markup, 'In a container')).toContain('checked')
    expect(lines(markup).join('\n')).toContain('With Podman.')
    expect(lines(markup).join('\n')).not.toContain('MB to download')
  })

  test('with no Docker or Podman, a container cannot be chosen, and it says how to get one', () => {
    const markup = rowOf({ ...offering({ runtime: null }) })
    expect(radio(markup, 'In a container')).toContain('disabled')
    expect(lines(markup).join('\n')).toContain('This needs Docker or Podman, and neither was found. Install one, then press Check again.')
  })
})

test("a check's how is folded under it, with its commands as they stand", () => {
  const how = { label: 'How to start Docker', intro: 'Docker does not answer.', steps: [{ words: 'Start its service:', commands: 'sudo systemctl enable --now docker' }] }
  const markup = rowOf({ readiness: { state: 'needs', checks: [{ id: 'container', label: 'Docker does not answer', ok: false, fix: 'It said no.', how }] } })
  expect(markup).toMatch(/<details[^>]*><summary>How to start Docker<\/summary>/)
  expect(lines(markup)).toContain('Docker does not answer.')
  expect(markup).toContain('<pre class="notice-commands">sudo systemctl enable --now docker</pre>')
})
