// The calls of toolkits' tools that are under way, so that each one's signal can be aborted: when its toolkit is
// released or switched off in the project, or the project is closed. What gives up the request itself (the agent
// cancels it, its connection drops, its session ends) comes in as a signal of its own (`mcp/server.ts`). Nothing waits
// for a call here: the app answers when the tool does.

interface Call {
  owner: string
  projectId: string
  /** The project's file had the toolkit on when the call began, so that its going off is a switch during the call. */
  wasOn: boolean
  /** A call of one of its tools, which a session makes: not a check the app runs. */
  tool: boolean
  controller: AbortController
}

export class ToolCalls {
  private readonly active = new Set<Call>()

  /** A call that begins. `over` is for when it is answered, after which its signal does not abort. */
  begin(owner: string, projectId: string, wasOn: boolean, request?: AbortSignal, of?: 'tool'): { signal: AbortSignal; over(): void } {
    const call: Call = { owner, projectId, wasOn, tool: of === 'tool', controller: new AbortController() }
    this.active.add(call)
    const givenUp = (): void => call.controller.abort()
    if (request?.aborted) givenUp()
    else request?.addEventListener('abort', givenUp, { once: true })
    return {
      signal: call.controller.signal,
      over: () => {
        request?.removeEventListener('abort', givenUp)
        this.active.delete(call)
      }
    }
  }

  /** Whether a call of one of the toolkit's tools is under way in the project, and has not been given up. */
  running(toolkit: string, projectId: string): boolean {
    return [...this.active].some((call) => call.tool && call.owner === toolkit && call.projectId === projectId && !call.controller.signal.aborted)
  }

  /** Of the calls of a toolkit's tools, as it is released. */
  cancelOwner(owner: string): void {
    this.abort((call) => call.owner === owner)
  }

  cancelProject(projectId: string): void {
    this.abort((call) => call.projectId === projectId)
  }

  /**
   * Of the toolkits switched off in the project while a call ran: `on` says whether one is on still. A session keeps
   * the tools it was given when it started, so a call it makes after the switch is left alone.
   */
  keepOwners(projectId: string, on: (owner: string) => boolean): void {
    this.abort((call) => call.projectId === projectId && call.wasOn && !on(call.owner))
  }

  private abort(which: (call: Call) => boolean): void {
    for (const call of [...this.active]) if (which(call)) call.controller.abort()
  }
}
