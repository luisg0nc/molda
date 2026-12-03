import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

const project = { id: 'p1', dir: '/tmp/lamp', name: 'lamp' }
const at = (search: string): Record<string, any> => {
  const window = { location: { search }, molda: { projects: { open: async () => ({ ok: true, project }), known: async () => [] } } }
  vi.stubGlobal('window', window)
  return window
}

it('gives a test the state, and a way to open a folder without a dialog', async () => {
  const window = at('?test=1')
  await import('./testHooks')
  expect(window.__moldaTest.state()).toMatchObject({ room: 'projects', project: null })
  await window.__moldaTest.open(project.dir)
  expect(window.__moldaTest.state().project).toEqual(project)
})

it('shows the Toolkits room and adds a toolkit from a folder, a file or an address without a dialog', async () => {
  const window = at('?test=1')
  const asked: unknown[] = []
  window.molda.toolkits = { addFrom: async (source: unknown) => (asked.push(source), { ok: true, id: 'kit' }) }
  await import('./testHooks')
  const sources = [{ folder: '/tmp/kit' }, { file: '/tmp/kit.tgz' }, { url: 'https://example.test/kit.tgz' }]
  for (const source of sources) expect(await window.__moldaTest.addToolkit(source)).toEqual({ ok: true, id: 'kit' })
  expect(asked).toEqual(sources)
  expect(window.__moldaTest.state().room).toBe('toolkits')
})

it('is not there outside a test', async () => {
  const window = at('')
  await import('./testHooks')
  expect(window.__moldaTest).toBeUndefined()
})
