import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { version as VERSION } from '../../../package.json'
import { APP, APP_TITLE } from '../../shared/app'
import type { ProjectInfo } from '../../shared/project'
import { BodyTooLarge, type Grant, type HttpRouter, readBody } from '../http'
import { fullName, HOST, type ToolRegistry } from './registry'
import { type Reply, refused } from './reply'

const BODY_LIMIT = 4 * 1024 * 1024

const ALWAYS = { 'anthropic/alwaysLoad': true } as const

export interface McpDeps {
  /** The project with this id, if it is the one open. */
  project(id: string): ProjectInfo | undefined
  registry: ToolRegistry
  /** What the server says of itself to the agent. */
  instructions(): string
  /** The ids of the toolkits switched on for the project's session; without it, or for undefined, every one is. */
  switchedOn?(projectId: string): ReadonlySet<string> | undefined
  /** What a toolkit is called, by its id. */
  toolkitName?(id: string): string
  /**
   * The pictures a tool answered a call with, by the id the CLI gives the call, which is the id of the tool use in its
   * stream (`TOOL_USE_ID`). A call that came with none is not handed over. The answer waits for this.
   */
  pictures?(projectId: string, toolUseId: string, pictures: Array<{ data: string; mimeType: string }>): Promise<void>
}

/** Where Claude Code puts the id of the tool use in a `tools/call`'s `_meta` (read in 2.1.332). */
const TOOL_USE_ID = 'claudecode/toolUseId'

type Message = { id?: unknown; method?: unknown; params?: { name?: unknown; requestId?: unknown } } | null

/** A request's messages: one, or a batch of them. */
const messagesOf = (body: unknown): Message[] => (Array.isArray(body) ? body : [body]) as Message[]

/** The names of the tools the messages call. */
const called = (messages: Message[]): Set<unknown> => new Set(messages.filter((m) => m?.method === 'tools/call').map((m) => m?.params?.name))

/** A JSON-RPC id as a key: 7 and "7" are two. */
const idKey = (id: unknown): string => JSON.stringify(id) ?? ''

/**
 * The tool calls under way, so that the agent's `notifications/cancelled` finds its call. Without MCP sessions each
 * request has a server of its own, and a cancel comes in another request than the call, so the SDK's server cannot
 * match them: the calls are held here, by the grant of the token each came with (a session's own) and the id the
 * agent gave it.
 */
class CallsById {
  private readonly active = new WeakMap<Grant, Map<string, Set<AbortController>>>()

  /** Holds the calls among the messages until `over`. Their signals, by id. */
  begin(grant: Grant, projectId: string, messages: Message[]): { signals: Map<string, AbortSignal>; over(): void } {
    let mine = this.active.get(grant)
    if (!mine) this.active.set(grant, (mine = new Map()))
    const signals = new Map<string, AbortSignal>()
    const held: Array<[string, AbortController]> = []
    for (const message of messages) {
      if (message?.method !== 'tools/call' || message.id === undefined) continue
      const key = `${projectId} ${idKey(message.id)}`
      const controller = new AbortController()
      let same = mine.get(key)
      if (!same) mine.set(key, (same = new Set()))
      same.add(controller)
      held.push([key, controller])
      signals.set(idKey(message.id), controller.signal)
    }
    return {
      signals,
      over: () => {
        for (const [key, controller] of held) {
          const same = mine.get(key)
          same?.delete(controller)
          if (same?.size === 0) mine.delete(key)
        }
      }
    }
  }

  /** Aborts the calls the cancels among the messages name. */
  cancel(grant: Grant, projectId: string, messages: Message[]): void {
    for (const message of messages) {
      if (message?.method !== 'notifications/cancelled') continue
      for (const controller of this.active.get(grant)?.get(`${projectId} ${idKey(message.params?.requestId)}`) ?? []) controller.abort()
    }
  }
}

/**
 * Hands over the pictures of an answer under the id of its call, before the answer goes out, so that they are there
 * when the CLI's stream says the call has ended. What goes wrong with that changes nothing of the answer.
 */
async function handPictures(deps: McpDeps, projectId: string, toolUseId: unknown, reply: Reply): Promise<void> {
  const pictures = reply.content.filter((one) => one.type === 'image')
  if (typeof toolUseId !== 'string' || pictures.length === 0) return
  try {
    await deps.pictures?.(projectId, toolUseId, pictures)
  } catch (e) {
    console.error(`the pictures of an answer were not kept: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/**
 * A server of the registry's tools as they stand now, each run on the project with this id: the host's, and those of
 * the toolkits switched on. One of a toolkit switched off is there only for a request that calls it, to be refused in
 * words, so no list holds it.
 */
function serverFor(deps: McpDeps, projectId: string, calls: Set<unknown>, givenUp: (id: unknown, closed: AbortSignal) => AbortSignal): McpServer {
  const server = new McpServer({ name: APP.name, version: VERSION }, { instructions: deps.instructions() })
  const on = deps.switchedOn?.(projectId)
  const given = deps.registry.list(on && new Set([HOST, ...on]))
  for (const tool of deps.registry.list()) {
    if (given.includes(tool)) continue
    const name = fullName(tool.owner, tool.name)
    if (!calls.has(name)) continue
    // Whatever the arguments: what is wrong with the call is not them.
    server.registerTool(name, { inputSchema: z.looseObject({}) }, async () => refused(`${deps.toolkitName?.(tool.owner) ?? tool.owner} is switched off in this project.`))
  }
  for (const tool of given) {
    server.registerTool(
      fullName(tool.owner, tool.name),
      { description: tool.description, inputSchema: z.strictObject(tool.input), _meta: tool.alwaysLoad ? ALWAYS : undefined },
      // The SDK's own signal aborts when this request's connection closes before the answer.
      async (input, extra) => {
        // An id of no open project is answered here, in words the agent reads.
        const project = deps.project(projectId)
        if (!project) return refused(`No project ${projectId} is open in ${APP_TITLE}.`)
        let reply: Reply
        try {
          reply = await tool.run(input, project, givenUp(extra.requestId, extra.signal))
        } catch (e) {
          return refused(e instanceof Error ? e.message : String(e))
        }
        await handPictures(deps, project.id, extra._meta?.[TOOL_USE_ID], reply)
        return reply
      }
    )
  }
  return server
}

/**
 * Serves `POST /mcp/<projectId>` (the router lets a request through only with a token of that project in its
 * `X-Molda-Session` header, its session's, and answers 404 otherwise): the MCP server an agent working on that project
 * is given, as Streamable HTTP without sessions. Each request gets a server and
 * a transport of its own, closed when its response is, so nothing is kept
 * between requests, any number of agents can ask at once, and each sees the
 * tools the registry holds then.
 */
export function mountMcp(http: HttpRouter, deps: McpDeps): void {
  const byId = new CallsById()
  http.route('/mcp', async (req, res, rest, grant) => {
    const rpcError = (status: number, message: string, headers: Record<string, string> = {}): void => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }))
    }
    if (rest.length !== 1) return rpcError(404, `Not found: the address ${APP_TITLE} gave ends in the id of a project`)
    // Without sessions there is no stream to open with GET and nothing to end with DELETE.
    if (req.method !== 'POST') return rpcError(405, 'Method not allowed: POST only', { allow: 'POST' })

    let body: unknown
    try {
      body = JSON.parse(await readBody(req, BODY_LIMIT))
    } catch (e) {
      if (e instanceof BodyTooLarge) return rpcError(413, e.message)
      return rpcError(400, 'Parse error: the body is not JSON')
    }

    const messages = messagesOf(body)
    byId.cancel(grant, rest[0], messages)
    const mine = byId.begin(grant, rest[0], messages)
    /** Aborts when the agent cancels the call, its connection drops, or its session ends. */
    const givenUp = (id: unknown, closed: AbortSignal): AbortSignal => {
      const cancelled = mine.signals.get(idKey(id))
      return AbortSignal.any([closed, grant.signal, ...(cancelled ? [cancelled] : [])])
    }
    const server = serverFor(deps, rest[0], called(messages), givenUp)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      mine.over()
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
  })
}
