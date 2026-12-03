// The SDK's own client over MOLDA's MCP server, mounted on a real HTTP server, for the tests of what its tools answer.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SESSION_HEADER, startHttp } from '../main/http'
import { mountMcp, type McpDeps } from '../main/mcp/server'

export type ToolResult = { content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>; isError?: boolean }

/** A server of its own, asked about `projectId` unless a call names another. `close` ends it. */
export async function toolsOver(deps: McpDeps, projectId: string) {
  const http = await startHttp()
  mountMcp(http, deps)
  const token = http.grant(['/mcp'])
  const clients = new Map<string, Promise<Client>>()
  const connect = (id: string = projectId): Promise<Client> => {
    let client = clients.get(id)
    if (!client) {
      const made = new Client({ name: 'test', version: '0' })
      client = made
        .connect(new StreamableHTTPClientTransport(new URL(http.url(`/mcp/${id}`)), { requestInit: { headers: { [SESSION_HEADER]: token } } }))
        .then(() => made)
      clients.set(id, client)
    }
    return client
  }
  const result = async (name: string, args: Record<string, unknown> = {}, id?: string) => (await (await connect(id)).callTool({ name, arguments: args })) as ToolResult
  /** A tool's text. */
  const call = async (name: string, args: Record<string, unknown> = {}, id?: string) => (await result(name, args, id)).content.map((c) => c.text ?? `<${c.type}>`).join('\n')
  const list = async (id?: string) => (await (await connect(id)).listTools()).tools
  const close = async (): Promise<void> => {
    await Promise.all([...clients.values()].map(async (client) => (await client).close()))
    await http.close()
  }
  return { connect, result, call, list, close }
}
