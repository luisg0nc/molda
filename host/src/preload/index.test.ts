import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { Bridge } from '../shared/bridge'

const seen = vi.hoisted(() => ({ exposed: new Map<string, unknown>(), invoked: [] as string[], sent: [] as string[], on: [] as string[], off: [] as string[], fail: null as string | null }))
vi.mock('electron', () => ({
  webUtils: { getPathForFile: (file: unknown) => `/dropped/${String(file)}` },
  contextBridge: { exposeInMainWorld: (name: string, value: unknown) => seen.exposed.set(name, value) },
  ipcRenderer: {
    invoke: async (channel: string) => {
      seen.invoked.push(channel)
      if (seen.fail !== null) throw new Error(`Error invoking remote method '${channel}': Error: ${seen.fail}`)
    },
    send: (channel: string) => seen.sent.push(channel),
    on: (channel: string) => seen.on.push(channel),
    removeListener: (channel: string) => seen.off.push(channel)
  }
}))

await import('./index')
const bridge = seen.exposed.get('molda') as Bridge

/** Every function of the bridge by its path. */
function paths(of: object, under = ''): string[] {
  return Object.entries(of).flatMap(([key, value]) => {
    if (typeof value === 'function') return [`${under}${key}`]
    // A fact the bridge says, such as the platform, is no function and has none below it.
    return typeof value === 'object' ? paths(value as object, `${under}${key}.`) : []
  })
}

it('is window.molda, with what the renderer may ask and nothing else', () => {
  expect(Object.keys(bridge).sort()).toEqual(['brief', 'builds', 'chat', 'exports', 'files', 'folders', 'goBack', 'items', 'jobs', 'layout', 'library', 'links', 'marks','notices', 'pictures', 'platform', 'project','projects', 'ready', 'scene', 'selection', 'session', 'shelf', 'sizes', 'theme', 'toolkitUi', 'toolkits', 'usage', 'view', 'window'])
  expect(paths(bridge.window).sort()).toEqual(['close', 'minimize', 'onState', 'toggleMaximize'])
  expect(paths(bridge.exports).sort()).toEqual(['item', 'keep', 'keepUpToDate', 'make', 'onChange', 'page', 'remove', 'removeFile', 'replace', 'replaceAll', 'run', 'save', 'saved', 'show', 'unsave', 'usual'])
  expect(paths(bridge.projects).sort()).toEqual(['archive', 'close', 'createWith', 'current', 'forget', 'known', 'onChange', 'open', 'pickFolder', 'pickParent', 'rename', 'reveal', 'summaries', 'trash'])
  expect(paths(bridge.pictures).sort()).toEqual(['list', 'onChange'])
  expect(paths(bridge.project).sort()).toEqual(['setToolkit', 'toolkits'])
  expect(paths(bridge.session).sort()).toEqual(['current', 'onStatus', 'start', 'stop', 'trust'])
  expect(paths(bridge.chat).sort()).toEqual(['answer', 'choice', 'history', 'interrupt', 'lastConversation', 'models', 'onCapabilities', 'onItem', 'onMeta', 'send', 'setChoice', 'setEffort', 'setMode', 'setModel'])
  expect(paths(bridge.usage)).toEqual(['project'])
  expect(paths(bridge.selection).sort()).toEqual(['get', 'onChange', 'said', 'set'])
  expect(paths(bridge.ready).sort()).toEqual(['homes', 'host'])
  expect(paths(bridge.theme).sort()).toEqual(['get', 'set'])
  expect(paths(bridge.layout).sort()).toEqual(['chatWidth', 'columns', 'display', 'mapZoom', 'setApplies', 'setChatWidth', 'setDisplay', 'setMapZoom','setPanelFolded', 'setPanelsWidth', 'setStripOpen'])
  expect(paths(bridge.toolkits).sort()).toEqual(['action', 'add', 'addFrom', 'answer', 'cancelAction', 'cancelDownload', 'check', 'list', 'onActionLine', 'onAsk', 'onChange', 'onDownload', 'remove', 'removeOther', 'setEngineIn'])
  expect(paths(bridge.builds).sort()).toEqual(['away', 'cancel', 'cancelAway', 'compare', 'list', 'onAway', 'onChange', 'problems', 'request', 'state'])
  expect(paths(bridge.jobs).sort()).toEqual(['cancel', 'list', 'onChange'])
  expect(paths(bridge.goBack).sort()).toEqual(['go', 'plan'])
  expect(paths(bridge.sizes).sort()).toEqual(['carry', 'checkedBy', 'keep', 'surface'])
  expect(paths(bridge.toolkitUi).sort()).toEqual(['call', 'onEvent', 'report'])
  expect(paths(bridge.notices)).toEqual(['onNotice'])
  expect(paths(bridge.view).sort()).toEqual(['answer', 'heard', 'looking', 'onAsk', 'resolveShow', 'selectShown'])
  expect(paths(bridge.scene).sort()).toEqual(['content', 'onChanged'])
  expect(paths(bridge.items).sort()).toEqual(['create', 'createFor', 'kinds', 'list', 'onChange', 'place', 'removal', 'remove'])
  expect(paths(bridge.marks).sort()).toEqual(['add', 'addOnRef', 'edit', 'list', 'onChange', 'resolve'])
  expect(paths(bridge.brief).sort()).toEqual(['add', 'addReferences', 'adopt', 'answer', 'checkAgain', 'chosen', 'edit', 'list', 'move', 'onChange', 'remove', 'state'])
  expect(paths(bridge.links).sort()).toEqual(['add', 'edit', 'list', 'onChange', 'removal', 'remove'])
  expect(paths(bridge.shelf).sort()).toEqual(['changeFolder', 'list', 'onChange', 'onPreviewsAgain', 'preview', 'previewLeave', 'remove', 'use', 'uses'])
  expect(paths(bridge.library).sort()).toEqual(['describe', 'onChange', 'preview', 'previewLeave', 'search', 'sections'])
  expect(paths(bridge.folders).sort()).toEqual(['leave', 'offers', 'onOffers', 'take'])
  expect(paths(bridge.files)).toEqual(['pathOf'])
  expect(bridge.files.pathOf('a.png' as never)).toBe('/dropped/a.png')
})

it('says which platform it runs on, as a string', () => {
  expect(typeof bridge.platform).toBe('string')
  expect(bridge.platform).toBe(process.platform)
})

it('says it listens for notices only once it does, so that none said before is lost', () => {
  const order: string[] = []
  seen.on.push = (channel: string) => order.push(`on ${channel}`)
  seen.sent.push = (channel: string) => order.push(`send ${channel}`)
  bridge.notices.onNotice(() => {})
  expect(order).toEqual(['on notices:notice', 'send notices:listen'])
  delete (seen.on as { push?: unknown }).push
  delete (seen.sent as { push?: unknown }).push
})

it('asks on the channels main listens on, and no other', () => {
  // What this test's calls ask, whatever another test has asked before it.
  for (const asked of [seen.invoked, seen.sent, seen.on, seen.off]) asked.length = 0
  for (const path of paths(bridge)) {
    const call = path.split('.').reduce<any>((at, key) => at[key], bridge) as (...args: unknown[]) => unknown
    const off = call(() => {})
    if (typeof off === 'function') off()
  }
  // `ipc.ts`, and the areas that have a file of their own beside it.
  const areas = readdirSync(resolve(__dirname, '../main/ipc')).map((name) => resolve(__dirname, '../main/ipc', name))
  const main = [resolve(__dirname, '../main/ipc.ts'), ...areas].map((file) => readFileSync(file, 'utf8')).join('\n')
  const named = (pattern: RegExp): string[] => [...new Set([...main.matchAll(pattern)].map((m) => m[1]!))].sort()
  expect([...seen.invoked].sort()).toEqual(named(/\bhandle\('([^']+)'/g))
  expect([...seen.sent].sort()).toEqual(named(/\bhear\('([^']+)'/g))
  // `window:state` is told by whoever makes the window, and `view:ask` by whoever asks it (`main/window.ts`).
  expect(seen.on.filter((c) => c !== 'window:state' && c !== 'view:ask').sort()).toEqual(named(/\bbroadcast\('([^']+)'/g))
  expect(seen.on).toContain('window:state')
  expect(readFileSync(resolve(__dirname, '../main/window.ts'), 'utf8')).toContain("send('view:ask'")
  expect([...seen.off].sort()).toEqual([...seen.on].sort())
})

it('rejects with the words main gave, without what Electron puts before them', async () => {
  seen.fail = 'That project is not open'
  await expect(bridge.session.start('p')).rejects.toThrow(/^That project is not open$/)
  seen.fail = null
})
