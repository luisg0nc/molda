// The tools MOLDA's MCP server serves: its own and those the toolkits register, one list that changes as toolkits are
// loaded and unloaded.

import { z, type ZodRawShape } from 'zod'
import { APP } from '../../shared/app'
import type { ProjectInfo } from '../../shared/project'
import type { Reply } from './reply'

/** The owner of MOLDA's own tools. */
export const HOST = APP.name
/** A tool's name, without its owner. */
export const NAME_RULE = /^[a-z][a-z0-9_]*$/
/** 64 characters, which a model's tool name may have, less the 12 of `mcp__molda__`. */
export const MAX_FULL_NAME = 52

export interface RegisteredTool {
  /** HOST or a toolkit id. */
  owner: string
  name: string
  description: string
  /** The arguments the tool takes; it takes no other. */
  input: ZodRawShape
  /** In the agent's context from the start, not only when it searches for it. */
  alwaysLoad?: boolean
  /** Called with arguments that fit `input`. `signal` aborts when the request that calls it is given up. */
  run(input: unknown, project: ProjectInfo, signal?: AbortSignal): Reply | Promise<Reply>
}

/** The name the server lists a tool by. */
export const fullName = (owner: string, name: string): string => (owner === HOST ? name : `${owner}_${name}`)

export class ToolRefused extends Error {}

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export class ToolRegistry {
  /** By full name. */
  private readonly tools = new Map<string, RegisteredTool>()

  /** Throws ToolRefused, adding nothing: a bad name or input, a full name too long, or one already taken. */
  add(tool: RegisteredTool): void {
    const full = fullName(tool.owner, tool.name)
    if (!NAME_RULE.test(tool.name)) throw new ToolRefused(`"${tool.name}" is no tool name: a small letter first, then small letters, digits and _`)
    if (full.length > MAX_FULL_NAME) throw new ToolRefused(`${full} is longer than ${MAX_FULL_NAME} characters`)
    const taken = this.tools.get(full)
    if (taken) throw new ToolRefused(`${full} is already a tool of ${taken.owner}`)
    try {
      // The list is made of every tool's input at once: one that cannot be said would leave the agent with none.
      z.toJSONSchema(z.strictObject(tool.input), { io: 'input' })
    } catch (e) {
      throw new ToolRefused(`${full} has an input that cannot be listed: ${(e as Error).message}`)
    }
    this.tools.set(full, tool)
  }

  removeOwner(owner: string): void {
    for (const [full, tool] of this.tools) if (tool.owner === owner) this.tools.delete(full)
  }

  /** Host tools first, then by owner, then by name. With `owners`, only the tools of those. */
  list(owners?: ReadonlySet<string>): RegisteredTool[] {
    return [...this.tools.values()].filter((t) => owners?.has(t.owner) ?? true).sort((a, b) => Number(b.owner === HOST) - Number(a.owner === HOST) || order(a.owner, b.owner) || order(a.name, b.name))
  }
}
