import { describe, expect, test } from 'vitest'
import { registerBriefTools } from './briefTools'
import { exportTools } from './exportTools'
import { registerHostTools } from './hostTools'
import { ToolRegistry } from './registry'
import { shelfTools } from './shelfTools'

/** What Claude Code holds an upfront tool's description to. */
const UPFRONT_LIMIT = 4096
/** The tools the agent needs in nearly every turn: loaded from the start, not found by a search. */
const UPFRONT = ['brief', 'build_wait', 'builds', 'describe', 'look', 'project']

// Registering reads no dependency, so none is given.
const registry = new ToolRegistry()
registerHostTools(registry, {} as Parameters<typeof registerHostTools>[1])
registerBriefTools(registry, {} as Parameters<typeof registerBriefTools>[1])
for (const tool of exportTools({} as Parameters<typeof exportTools>[0])) registry.add(tool)
for (const tool of shelfTools({} as Parameters<typeof shelfTools>[0])) registry.add(tool)
const own = registry.list().filter((tool) => tool.owner === 'molda')

describe("MOLDA's own tools loaded from the start", () => {
  test('exactly project, look, describe, builds, build_wait and brief are marked', () => {
    expect(own.filter((tool) => tool.alwaysLoad).map((tool) => tool.name).sort()).toEqual(UPFRONT)
  })

  test('each of them has a description under the limit of an upfront tool', () => {
    for (const tool of own.filter((one) => one.alwaysLoad)) expect(tool.description.length, tool.name).toBeLessThan(UPFRONT_LIMIT)
  })
})
