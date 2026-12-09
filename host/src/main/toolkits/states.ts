// The toolkits as the rest of the app sees them: what the loader knows of each, with what it cannot know (its tools,
// its sub-agents, whether it is ready) laid over it, and what a session is given of those that are loaded.

import { APP } from '../../shared/app'
import { pressWords, setupSteps } from '../../shared/readiness'
import type { ToolkitEngine, ToolkitLight, ToolkitState } from '../../shared/toolkits'
import { fullName, type ToolRegistry } from '../mcp/registry'
import { systemPrompt } from '../prompt'
import { said } from '../../shared/within'
import { readAgents } from './agents'
import type { Loader } from './loader'
import type { ReadinessBook } from './readiness'
import { buildPlugin, type Plugin, PLUGIN_NAME } from './skills'

export interface StateParts {
  loader: Pick<Loader, 'states' | 'loaded'>
  registry: ToolRegistry
  readiness: ReadinessBook
  /** Where a loaded toolkit's engines run on this computer, for the room; not said where not given. */
  engine?: (id: string) => Promise<ToolkitEngine>
}

/** By name, as the window and the `project` tool have them. One that is not loaded has nothing laid over it. */
export async function toolkitStates({ loader, registry, readiness, engine }: StateParts): Promise<ToolkitState[]> {
  const manifests = new Map(loader.loaded().map((one) => [one.manifest.id, one.manifest]))
  return Promise.all(
    loader.states().map(async (state) => {
      const manifest = state.status === 'loaded' ? manifests.get(state.id) : undefined
      if (!manifest) return state
      const read = manifest.agents === undefined ? { agents: [], problems: [] } : await readAgents(state.dir, manifest.agents)
      const action = readiness.acting(state.id)
      const where = engine ? await engine(state.id) : undefined
      return {
        ...state,
        ...(action ? { action } : {}),
        ...(where ? { engine: where } : {}),
        tools: registry.list().filter((t) => t.owner === state.id).map((t) => fullName(t.owner, t.name)),
        agents: read.agents.map(({ name, description, model }) => ({ name, description, model })),
        agentProblems: read.problems,
        readiness: readiness.get(state.id)
      }
    })
  )
}

/** A toolkit's state in a few words. Its tools run while it is `checking` (`mainHost.ts`). */
export function stateWords({ status, readiness: { state, checks } }: ToolkitState): string {
  if (status !== 'loaded') return 'did not load'
  if (state === 'unknown' || state === 'checking') return 'checking'
  if (state === 'ready') return 'ready'
  return state === 'needs' && setupSteps(checks) ? 'not set up yet' : 'not ready'
}

/** The one light of a toolkit. A ready one with a failed optional check is short of something, so it is not green. */
export function stateLight({ status, readiness: { state, checks } }: ToolkitState): ToolkitLight {
  if (status !== 'loaded' || state === 'no-answer') return 'fail'
  if (state === 'unknown' || state === 'checking') return 'wait'
  return state === 'needs' || checks.some((check) => !check.ok) ? 'warn' : 'ok'
}

/** The same for the `project` tool, which tells the agent what the person is to press for one that is not set up. */
export function agentWords(toolkit: ToolkitState): string {
  const words = stateWords(toolkit)
  const steps = words === 'not set up yet' ? setupSteps(toolkit.readiness.checks) : null
  return steps ? `${words}: ${pressWords(steps)}` : words
}

/**
 * The plugin and the system prompt of a session that starts now, of the toolkits that are loaded and, by their ids in
 * `on`, switched on in its project. It does not reject: a plugin that cannot be made is left out.
 */
export async function sessionToolkits(
  loader: Pick<Loader, 'loaded'>,
  into: string,
  opts: { on: readonly string[]; subagents: boolean; log?(id: string, message: string): void }
): Promise<{ plugin?: Plugin; prompt: string }> {
  const loaded = loader.loaded().filter(({ manifest }) => opts.on.includes(manifest.id))
  const toolkits = loaded.map(({ manifest }) => ({ name: manifest.name, description: manifest.description }))
  const kits = loaded.map(({ manifest, dir }) => ({ id: manifest.id, dir, skill: manifest.skill, agents: manifest.agents }))
  let plugin: Plugin | null = null
  const described = new Map<string, string>()
  try {
    plugin = await buildPlugin(kits, into, opts)
    for (const { id, dir, agents } of kits) {
      if (agents === undefined) continue
      for (const agent of (await readAgents(dir, agents)).agents) described.set(`${PLUGIN_NAME}:${id}:${agent.name}`, agent.description)
    }
  } catch (e) {
    opts.log?.(APP.name, `the skills could not be made ready: ${said(e)}`)
  }
  const agents = (plugin?.agents ?? []).map((name) => ({ name, description: described.get(name) ?? '' }))
  const allOff = loaded.length === 0 && loader.loaded().length > 0
  return { ...(plugin ? { plugin } : {}), prompt: systemPrompt(toolkits, agents, allOff) }
}
