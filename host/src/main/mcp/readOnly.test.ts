import { expect, test } from 'vitest'
import { type BriefToolDeps, registerBriefTools } from './briefTools'
import { exportTools } from './exportTools'
import { libraryTool } from './libraryTool'
import { type HostToolDeps, registerHostTools } from './hostTools'
import { READ_ONLY_HOST_TOOLS } from './readOnly'
import { HOST, ToolRegistry } from './registry'
import { shelfTools } from './shelfTools'

/** Every tool of the host's. Registering one asks nothing of what it is made with, so none is given. */
function hostToolNames(): string[] {
  const registry = new ToolRegistry()
  registerHostTools(registry, {} as HostToolDeps)
  registerBriefTools(registry, {} as BriefToolDeps)
  for (const tool of [...exportTools({} as never), ...shelfTools({} as never), ...libraryTool({} as never)]) registry.add(tool)
  return registry.list().filter((tool) => tool.owner === HOST).map((tool) => tool.name)
}

test('each name is a tool of the host', () => {
  const there = hostToolNames()
  // Fails rather than pass on nothing if the tools are ever registered elsewhere.
  expect(there).toContain('entry_add')
  expect(READ_ONLY_HOST_TOOLS.filter((name) => !there.includes(name))).toEqual([])
})

test('no tool that writes, moves the person or waits is on the list', () => {
  const others = [
    'entry_add', 'entry_edit', 'entry_remove', 'question_close', 'link_add', 'link_edit', 'link_remove', 'brief_check',
    'item_new', 'item_place', 'item_reference', 'item_remove', 'mark_add', 'mark_resolve', 'select', 'show', 'export', 'shelf_put', 'shelf_use', 'build_wait'
  ]
  expect(others.filter((name) => (READ_ONLY_HOST_TOOLS as readonly string[]).includes(name))).toEqual([])
})
