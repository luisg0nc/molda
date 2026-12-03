import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { LibraryDescribed, LibrarySearched, LibrarySection } from '../../shared/library'
import { LibraryDesk } from '../library/desk'
import { type LibraryToolDeps, libraryTool } from './libraryTool'
import { HOST, ToolRegistry } from './registry'
import { READ_ONLY_HOST_TOOLS } from './readOnly'
import type { Reply } from './reply'

const project = { id: 'p000000000000', dir: '/projects/lamp', name: 'lamp' }
const section = (over: Partial<LibrarySection> = {}): LibrarySection => ({ toolkit: 'alpha', toolkitName: 'Alpha', id: 'screws', name: 'Screws', notReady: null, ...over })

function made(over: Partial<LibraryToolDeps['library']> = {}, on: string[] | undefined = ['alpha', 'beta']) {
  const sections = [section(), section({ id: 'nuts', name: 'Nuts' }), section({ toolkit: 'beta', toolkitName: 'Beta', id: 'symbols', name: 'Symbols', notReady: 'The catalogue was not found. Install it.' })]
  const library: LibraryToolDeps['library'] = {
    sections: vi.fn((set?: ReadonlySet<string>) => sections.filter((one) => !set || set.has(one.toolkit))),
    search: vi.fn(async (): Promise<LibrarySearched> => ({ ok: true, entries: [{ id: 'iso-4762', name: 'ISO 4762', line: 'Socket head cap screw', group: 'ISO' }, { id: 'din-912', name: 'DIN 912', line: 'The same, by DIN' }], more: 0 })),
    describe: vi.fn(async (): Promise<LibraryDescribed> => ({ ok: true, words: 'A socket head cap screw. Takes size and length.', use: 'Make an ISO 4762 screw at the size asked.' })),
    ...over
  }
  const [tool] = libraryTool({ library, sessionToolkits: () => (on ? new Set(on) : undefined) })
  const call = async (input: unknown = {}): Promise<{ text: string; refused: boolean }> => {
    const reply: Reply = await tool!.run(z.strictObject(tool!.input).parse(input), project)
    return { text: reply.content.map((one) => ('text' in one ? one.text : '')).join(''), refused: reply.isError === true }
  }
  return { library, call, tool: tool! }
}

test('the tool is the host\'s, named library, and a sub-agent may be given it: it only reads', () => {
  const registry = new ToolRegistry()
  for (const tool of made().library ? libraryTool({ library: made().library }) : []) registry.add(tool)
  expect(registry.list().map((tool) => [tool.owner, tool.name])).toEqual([[HOST, 'library']])
  expect(READ_ONLY_HOST_TOOLS).toContain('library')
})

test('with no toolkit it lists the libraries of the toolkits switched on, each ready or not, with how to ask', async () => {
  const { call, library } = made()
  const { text, refused } = await call()
  expect(refused).toBe(false)
  expect(text).toContain('- alpha/screws: Screws, of Alpha. Ready.')
  expect(text).toContain('- alpha/nuts: Nuts, of Alpha. Ready.')
  expect(text).toContain('- beta/symbols: Symbols, of Beta. Not ready: The catalogue was not found. Install it.')
  expect(text).toContain('`toolkit`')
  expect(library.sections).toHaveBeenCalledWith(new Set(['alpha', 'beta']))
})

test('a toolkit that is not switched on in the session has no library to the agent', async () => {
  const { call, library } = made({}, ['beta'])
  expect((await call()).text).not.toContain('alpha/')
  const asked = await call({ toolkit: 'alpha', library: 'screws', query: 'iso' })
  expect(asked.refused).toBe(true)
  expect(asked.text).toContain('alpha has no library')
  expect(library.search).not.toHaveBeenCalled()
})

test('with none anywhere it says so', async () => {
  const { call } = made({ sections: () => [] })
  expect(await call()).toEqual({ text: expect.stringContaining('No toolkit that is switched on has a library'), refused: false })
})

test("two searches of the agent's at once, as two sub-agents make them, are both answered", async () => {
  const waits: Array<() => void> = []
  const desk = new LibraryDesk({
    libraries: () => new Map([['screws', { id: 'screws', name: 'Screws', needs: [], search: (query: string) => new Promise((resolve) => waits.push(() => resolve({ entries: [{ id: query, name: query, line: '' }] }))), describe: async () => ({ words: 'w', use: 'u' }) }]]),
    toolkits: () => [{ id: 'alpha', name: 'Alpha', version: '1.0.0' }],
    cannotUse: () => null
  })
  const [tool] = libraryTool({ library: desk })
  const ask = (query: string) => tool!.run({ toolkit: 'alpha', query }, project) as Promise<Reply>
  const both = [ask('iso'), ask('din')]
  await vi.waitFor(() => expect(waits).toHaveLength(2))
  for (const answer of waits) answer()
  expect((await Promise.all(both)).map((reply) => [reply.isError === true, reply.content[0]])).toEqual([
    [false, { type: 'text', text: '- iso: iso.' }],
    [false, { type: 'text', text: '- din: din.' }]
  ])
})

test('a search lists id, name, heading and line', async () => {
  const { call, library } = made()
  const { text, refused } = await call({ toolkit: 'alpha', library: 'screws', query: 'iso' })
  expect(refused).toBe(false)
  expect(text).toBe('- iso-4762: ISO 4762 [ISO]. Socket head cap screw\n- din-912: DIN 912. The same, by DIN')
  expect(library.search).toHaveBeenCalledWith('alpha', 'screws', 'iso')
})

test('a search with no query asks for what the library lists first', async () => {
  const { call, library } = made()
  await call({ toolkit: 'alpha', library: 'screws' })
  expect(library.search).toHaveBeenCalledWith('alpha', 'screws', '')
})

test('a search that matched beyond what it lists says "N more, narrow the search"', async () => {
  const { call } = made({ search: async () => ({ ok: true, entries: [{ id: 'a', name: 'A', line: '' }], more: 37 }) })
  expect((await call({ toolkit: 'alpha', library: 'screws', query: 'a' })).text).toBe('- a: A.\n37 more, narrow the search.')
})

test('a search that matched nothing says so', async () => {
  const { call } = made({ search: async () => ({ ok: true, entries: [], more: 0 }) })
  expect((await call({ toolkit: 'alpha', library: 'screws', query: 'zzz' })).text).toBe('No entry matches "zzz".')
})

test('a toolkit with one library needs no `library`; with several the agent is told which there are', async () => {
  const { call } = made()
  expect((await call({ toolkit: 'beta', query: 'a' })).refused).toBe(false)
  const several = await call({ toolkit: 'alpha', query: 'a' })
  expect(several.refused).toBe(true)
  expect(several.text).toContain('screws, nuts')
})

test.each([
  [{ ok: false, why: 'not-ready', words: 'The catalogue was not found. Install it.' }, 'The catalogue was not found. Install it.'],
  [{ ok: false, why: 'not-answering', words: 'Screws did not answer in 5 s.' }, 'Screws did not answer in 5 s.'],
  [{ ok: false, why: 'replaced' }, 'A newer search took its place']
] as const)('a search that comes to %j is refused in words', async (answer, words) => {
  const { call } = made({ search: async () => answer as LibrarySearched })
  const said = await call({ toolkit: 'alpha', library: 'screws', query: 'a' })
  expect(said.refused).toBe(true)
  expect(said.text).toContain(words)
})

test("an entry is described with its words and how to ask the toolkit for it, which the entry's family parameters are part of", async () => {
  const { call, library } = made()
  const { text, refused } = await call({ toolkit: 'alpha', library: 'screws', entry: 'iso-4762' })
  expect(refused).toBe(false)
  expect(text).toBe('A socket head cap screw. Takes size and length.\n\nHow to use it: Make an ISO 4762 screw at the size asked.')
  expect(library.describe).toHaveBeenCalledWith('alpha', 'screws', 'iso-4762')
})

test('an entry that cannot be described is refused with the reason', async () => {
  const { call } = made({ describe: async () => ({ ok: false, problem: 'There is no entry x.' }) })
  expect(await call({ toolkit: 'alpha', library: 'screws', entry: 'x' })).toEqual({ text: 'There is no entry x.', refused: true })
})

test('it takes no more than its input, and its description says what it is for', () => {
  const { tool } = made()
  expect(Object.keys(tool.input).sort()).toEqual(['entry', 'library', 'query', 'toolkit'])
  expect(tool.description).toContain('narrow the search')
  expect(tool.description).toContain('50')
})
