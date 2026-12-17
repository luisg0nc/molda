import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { APP } from '../shared/app'
import type { Bridge } from '../shared/bridge'
import { exportsBridge } from './exports'
import { foldersBridge } from './folders'
import { goBackBridge } from './goBack'
import { invoke, subscribe } from './ipc'
import { libraryBridge } from './library'
import { shelfBridge } from './shelf'
import { sizesBridge } from './sizes'

// Channel names are those of src/main/ipc.ts.
const bridge: Bridge = {
  ...exportsBridge,
  ...shelfBridge,
  ...libraryBridge,
  ...goBackBridge,
  ...foldersBridge,
  ...sizesBridge,
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    onState: (cb) => subscribe('window:state', cb)
  },
  theme: {
    get: () => invoke('theme:get'),
    set: (theme) => invoke('theme:set', theme)
  },
  layout: {
    chatWidth: () => invoke('layout:chatWidth'),
    setChatWidth: (width) => invoke('layout:setChatWidth', width),
    columns: () => invoke('layout:columns'),
    setPanelsWidth: (width) => invoke('layout:setPanelsWidth', width),
    setPanelFolded: (key, folded) => invoke('layout:setPanelFolded', key, folded),
    setApplies: (applies) => invoke('layout:setApplies', applies),
    setStripOpen: (key, open) => invoke('layout:setStripOpen', key, open),
    display: () => invoke('layout:display'),
    setDisplay: (display) => invoke('layout:setDisplay', display),
    mapZoom: (dir) => invoke('layout:mapZoom', dir),
    setMapZoom: (dir, zoom) => invoke('layout:setMapZoom', dir, zoom)
  },
  projects: {
    known: () => invoke('projects:known'),
    open: (dir) => invoke('projects:open', dir),
    pickFolder: () => invoke('projects:pickFolder'),
    summaries: () => invoke('projects:summaries'),
    createWith: (spec) => invoke('projects:createWith', spec),
    pickParent: () => invoke('projects:pickParent'),
    rename: (dir, name) => invoke('projects:rename', dir, name),
    forget: (dir) => invoke('projects:forget', dir),
    archive: (dir, archived) => invoke('projects:archive', dir, archived),
    reveal: (dir) => invoke('projects:reveal', dir),
    trash: (dir) => invoke('projects:trash', dir),
    close: () => invoke('projects:close'),
    current: () => invoke('projects:current'),
    onChange: (cb) => subscribe('projects:change', cb)
  },
  project: {
    toolkits: () => invoke('project:toolkits'),
    setToolkit: (id, on) => invoke('project:setToolkit', id, on)
  },
  session: {
    current: (projectId) => invoke('session:current', projectId),
    start: (projectId, opts) => invoke('session:start', projectId, opts),
    trust: (projectId) => invoke('session:trust', projectId),
    stop: (sessionId) => invoke('session:stop', sessionId),
    onStatus: (cb) => subscribe('session:status', cb)
  },
  chat: {
    history: (sessionId) => invoke('chat:history', sessionId),
    lastConversation: (projectId) => invoke('chat:lastConversation', projectId),
    send: (sessionId, prompt) => invoke('chat:send', sessionId, prompt),
    answer: (sessionId, requestId, answer) => ipcRenderer.send('chat:answer', sessionId, requestId, answer),
    interrupt: (sessionId) => invoke('chat:interrupt', sessionId),
    setModel: (sessionId, model) => invoke('chat:setModel', sessionId, model),
    setMode: (sessionId, mode) => invoke('chat:setMode', sessionId, mode),
    setEffort: (sessionId, effort) => invoke('chat:setEffort', sessionId, effort),
    models: () => invoke('chat:models'),
    choice: () => invoke('chat:choice'),
    setChoice: (choice) => invoke('chat:setChoice', choice),
    onItem: (cb) => subscribe('chat:item', cb),
    onMeta: (cb) => subscribe('chat:meta', cb),
    onCapabilities: (cb) => subscribe('chat:capabilities', cb)
  },
  usage: {
    project: (projectId) => invoke('usage:project', projectId)
  },
  selection: {
    get: (projectId) => invoke('selection:get', projectId),
    set: (projectId, refs, from, drawn) => invoke('selection:set', projectId, refs, from, drawn),
    said: (projectId) => invoke('selection:said', projectId),
    onChange: (cb) => subscribe('selection:change', cb)
  },
  view: {
    onAsk: (cb) => subscribe('view:ask', cb),
    answer: (id, answer) => ipcRenderer.send('view:answer', id, answer),
    heard: (id) => ipcRenderer.send('view:heard', id),
    looking: (projectId, view) => ipcRenderer.send('view:looking', projectId, view),
    selectShown: (projectId, ref) => invoke('view:selectShown', projectId, ref),
    resolveShow: (projectId, asked) => invoke('view:resolveShow', projectId, asked)
  },
  marks: {
    list: (projectId) => invoke('marks:list', projectId),
    add: (projectId, mark) => invoke('marks:add', projectId, mark),
    addOnRef: (projectId, ref) => invoke('marks:addOnRef', projectId, ref),
    edit: (projectId, id, note) => invoke('marks:edit', projectId, id, note),
    resolve: (projectId, id) => invoke('marks:resolve', projectId, id),
    onChange: (cb) => subscribe('marks:change', cb)
  },
  brief: {
    list: (projectId) => invoke('brief:list', projectId),
    state: (projectId) => invoke('brief:state', projectId),
    add: (projectId, entry) => invoke('brief:add', projectId, entry),
    edit: (projectId, id, change) => invoke('brief:edit', projectId, id, change),
    remove: (projectId, id) => invoke('brief:remove', projectId, id),
    adopt: (projectId, id) => invoke('brief:adopt', projectId, id),
    move: (projectId, id, scope) => invoke('brief:move', projectId, id, scope),
    answer: (dir, id, answer) => invoke('brief:answer', dir, id, answer),
    chosen: (sessionId, requestId) => invoke('brief:chosen', sessionId, requestId),
    addReferences: (projectId, scope, paths) => invoke('brief:addReferences', projectId, scope, paths),
    checkAgain: (projectId) => invoke('brief:checkAgain', projectId),
    onChange: (cb) => subscribe('brief:change', cb)
  },
  links: {
    list: (projectId) => invoke('links:list', projectId),
    add: (projectId, link) => invoke('links:add', projectId, link),
    edit: (projectId, id, says) => invoke('links:edit', projectId, id, says),
    removal: (projectId, id) => invoke('links:removal', projectId, id),
    remove: (projectId, id) => invoke('links:remove', projectId, id),
    onChange: (cb) => subscribe('links:change', cb)
  },
  pictures: {
    list: (projectId) => invoke('pictures:list', projectId),
    onChange: (cb) => subscribe('pictures:change', cb)
  },
  files: {
    // Electron's own: a page is given no path of a file by the file itself.
    pathOf: (file) => webUtils.getPathForFile(file)
  },
  items: {
    list: (projectId) => invoke('items:list', projectId),
    kinds: (projectId) => invoke('items:kinds', projectId),
    create: (projectId, spec) => invoke('items:create', projectId, spec),
    createFor: (projectId, toolkit, spec) => invoke('items:createFor', projectId, toolkit, spec),
    place: (projectId, itemId) => invoke('items:place', projectId, itemId),
    removal: (projectId, itemId) => invoke('items:removal', projectId, itemId),
    remove: (projectId, itemId) => invoke('items:remove', projectId, itemId),
    onChange: (cb) => subscribe('items:change', cb)
  },
  builds: {
    state: (projectId) => invoke('builds:state', projectId),
    onChange: (cb) => subscribe('builds:change', cb),
    request: (projectId, itemId) => invoke('builds:request', projectId, itemId),
    cancel: (projectId, itemId) => invoke('builds:cancel', projectId, itemId),
    list: (projectId, itemId) => invoke('builds:list', projectId, itemId),
    compare: (projectId, ask) => invoke('builds:compare', projectId, ask),
    problems: (projectId, itemId, number) => invoke('builds:problems', projectId, itemId, number),
    away: () => invoke('builds:away'),
    onAway: (cb) => subscribe('builds:awayChange', cb),
    cancelAway: (projectId, itemId) => invoke('builds:cancelAway', projectId, itemId)
  },
  jobs: {
    list: (projectId) => invoke('jobs:list', projectId),
    cancel: (projectId, itemId) => invoke('jobs:cancel', projectId, itemId),
    onChange: (cb) => subscribe('jobs:change', cb)
  },
  ready: {
    host: () => invoke('ready:host'),
    homes: () => invoke('ready:homes')
  },
  toolkits: {
    list: () => invoke('toolkits:list'),
    check: (id) => invoke('toolkits:check', id),
    action: (id, actionId) => invoke('toolkits:action', id, actionId),
    cancelAction: (id) => invoke('toolkits:cancelAction', id),
    setEngineIn: (id, where, opts) => invoke('toolkits:setEngineIn', id, where, opts),
    onActionLine: (cb) => subscribe('toolkits:actionLine', cb),
    add: (how) => invoke('toolkits:add', how),
    addFrom: (source) => invoke('toolkits:addFrom', source),
    onDownload: (cb) => subscribe('toolkits:download', cb),
    cancelDownload: (download) => invoke('toolkits:cancelDownload', download),
    remove: (id) => invoke('toolkits:remove', id),
    removeOther: (id, dir) => invoke('toolkits:removeOther', id, dir),
    onChange: (cb) => subscribe('toolkits:change', cb),
    onAsk: (cb) => subscribe('toolkits:ask', cb),
    answer: (ask, yes) => ipcRenderer.send('toolkits:answer', ask, yes)
  },
  toolkitUi: {
    call: (id, op, body, pressed) => invoke('toolkit:call', { id, op, body, pressed: pressed === true }),
    report: (report) => ipcRenderer.send('toolkit:uiState', report),
    onEvent: (cb) => subscribe('toolkit:event', cb)
  },
  scene: {
    content: (projectId, itemId, build) => invoke('scene:content', projectId, itemId, build),
    onChanged: (cb) => subscribe('scene:changed', cb)
  },
  notices: {
    onNotice: (cb) => {
      const off = subscribe('notices:notice', cb)
      // Main then sends those it holds.
      ipcRenderer.send('notices:listen')
      return off
    }
  }
}

contextBridge.exposeInMainWorld(APP.bridge, bridge)
