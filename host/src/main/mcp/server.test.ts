// MOLDA's MCP server, through the real HTTP server and the SDK's own client.
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { ProjectInfo } from '../../shared/project'
import { toolsOver } from '../../test/mcp'
import { type HttpRouter, SESSION_HEADER, startHttp } from '../http'
import { ToolRegistry } from './registry'
import { text } from './reply'
import { mountMcp } from './server'

const project: ProjectInfo = { id: 'p0123456789ab', dir: '/work/desk lamp', name: 'desk lamp' }
const OTHER = 'pffffffffffff'
/** What the tools were run with. */
const ran: Array<{ input: unknown; project: ProjectInfo }> = []

const registry = new ToolRegistry()
registry.add({
  owner: 'example',
  name: 'echo',
  description: 'Says it back',
  input: { text: z.string().max(10) },
  run: (input, on) => {
    ran.push({ input, project: on })
    return text(`You said: ${(input as { text: string }).text}`)
  }
})
registry.add({ owner: 'molda', name: 'first', description: "One of the host's", input: {}, alwaysLoad: true, run: () => text('first') })
registry.add({
  owner: 'example',
  name: 'throws',
  description: 'Throws at once',
  input: {},
  run: () => {
    throw new Error('the thing broke')
  }
})
registry.add({ owner: 'example', name: 'rejects', description: 'Rejects later', input: {}, run: () => Promise.reject('a bare word') })

/** The signals `waits` was run with; it answers when its signal aborts, or when its test lets it. */
const waits: Array<{ signal: AbortSignal; end(): void }> = []
registry.add({
  owner: 'example',
  name: 'waits',
  description: 'Waits to be given up',
  input: {},
  run: (_input, _on, signal) =>
    new Promise((resolve) => {
      const end = (): void => resolve(text('over'))
      waits.push({ signal: signal!, end })
      signal!.addEventListener('abort', end, { once: true })
    })
})

const deps = { project: (id: string) => (id === project.id ? project : undefined), registry, instructions: () => 'What this server is.' }

let mcp: Awaited<ReturnType<typeof toolsOver>>
let http: HttpRouter
let token: string

beforeAll(async () => {
  mcp = await toolsOver(deps, project.id)
  // A server of its own for what only a bare request can show.
  http = await startHttp()
  mountMcp(http, deps)
  token = http.grant([`/mcp/${project.id}`, `/mcp/${OTHER}`])
})

afterAll(async () => {
  await mcp.close()
  await http.close()
})

function raw(method: string, path: string, headers: Record<string, string>, body = '{}'): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: http.port, path, method, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let said = ''
      res.on('data', (chunk) => (said += chunk))
      res.on('end', () => done({ status: res.statusCode ?? 0, body: said }))
    })
    req.on('error', fail)
    req.end(method === 'POST' ? body : undefined)
  })
}

describe("MOLDA's MCP server", () => {
  it("answers 404 without the project's token, and with a token of another project", async () => {
    const other = http.grant(['/mcp/pother0000000'])
    const without: Record<string, string>[] = [{}, { [SESSION_HEADER]: other }]
    for (const headers of without) {
      expect((await raw('POST', `/mcp/${project.id}`, headers)).status).toBe(404)
    }
  })

  it('answers 405 to GET, and 404 to a path that is not one project id', async () => {
    const mine = { [SESSION_HEADER]: token }
    expect((await raw('GET', `/mcp/${project.id}`, mine)).status).toBe(405)
    const below = await raw('POST', `/mcp/${project.id}/more`, mine)
    expect(below.status).toBe(404)
    expect(below.body).toContain('the address MOLDA gave ends in the id of a project')
  })

  it('answers 400 to a body that is no JSON', async () => {
    expect((await raw('POST', `/mcp/${project.id}`, { [SESSION_HEADER]: token }, '{nope')).status).toBe(400)
  })

  it('answers 413 to a body over 4 MiB', async () => {
    const reply = await raw('POST', `/mcp/${project.id}`, { [SESSION_HEADER]: token }, JSON.stringify({ pad: 'x'.repeat(4 * 1024 * 1024) }))
    expect(reply.status).toBe(413)
  })

  it("lists the registry's tools by their full names, those marked so loaded up front", async () => {
    const tools = await mcp.list()
    expect(tools.map((t) => t.name)).toEqual(['first', 'example_echo', 'example_rejects', 'example_throws', 'example_waits'])
    expect(tools.map((t) => t._meta?.['anthropic/alwaysLoad'])).toEqual([true, undefined, undefined, undefined, undefined])
    expect(tools[1].description).toBe('Says it back')
    expect(tools[1].inputSchema).toMatchObject({ type: 'object', properties: { text: { type: 'string', maxLength: 10 } }, required: ['text'] })
  })

  it("is named molda, says what the caller says of it, and is served at the version of the host's package.json", async () => {
    const { version } = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8')) as { version: string }
    const client = await mcp.connect()
    expect(client.getServerVersion()).toMatchObject({ name: 'molda', version })
    expect(client.getInstructions()).toBe('What this server is.')
  })

  it('runs a tool with its input and the open project', async () => {
    ran.length = 0
    expect(await mcp.call('example_echo', { text: 'hi' })).toBe('You said: hi')
    expect(ran).toEqual([{ input: { text: 'hi' }, project }])
  })

  it('refuses an input the tool does not take, or an argument it does not have, and does not run it', async () => {
    ran.length = 0
    for (const args of [{ text: 'far too long a text' }, { text: 'hi', id: 'x' }, {}]) {
      const result = await mcp.result('example_echo', args)
      expect(result.isError, JSON.stringify(args)).toBe(true)
    }
    expect(ran).toEqual([])
  })

  it('answers an id with no open project in words, as an error result, and runs nothing', async () => {
    ran.length = 0
    const result = await mcp.result('example_echo', { text: 'hi' }, OTHER)
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: `No project ${OTHER} is open in MOLDA.` }] })
    expect(ran).toEqual([])
  })

  it('turns a throw into a refusal in its words, and goes on serving', async () => {
    expect(await mcp.result('example_throws')).toEqual({ isError: true, content: [{ type: 'text', text: 'the thing broke' }] })
    expect(await mcp.result('example_rejects')).toEqual({ isError: true, content: [{ type: 'text', text: 'a bare word' }] })
    expect(await mcp.call('first')).toBe('first')
  })
})

describe('the MCP server of a project with a toolkit switched off', () => {
  let off: Awaited<ReturnType<typeof toolsOver>>
  let given: Set<string>

  beforeAll(async () => {
    off = await toolsOver({ ...deps, switchedOn: () => given, toolkitName: (id) => (id === 'example' ? 'Example' : id) }, project.id)
  })
  beforeEach(() => {
    given = new Set()
    ran.length = 0
  })
  afterAll(() => off.close())

  it("lists the host's tools and none of the toolkit's", async () => {
    expect((await off.list()).map((t) => t.name)).toEqual(['first'])
    expect(await off.call('first')).toBe('first')
  })

  it('refuses a call to one of its tools in words, whatever the arguments, and runs nothing', async () => {
    for (const args of [{ text: 'hi' }, {}, { other: 1 }]) {
      expect(await off.result('example_echo', args)).toEqual({ isError: true, content: [{ type: 'text', text: 'Example is switched off in this project.' }] })
    }
    expect(ran).toEqual([])
  })

  it('lists and runs them again for a session that has it on', async () => {
    given = new Set(['example'])
    expect((await off.list()).map((t) => t.name)).toEqual(['first', 'example_echo', 'example_rejects', 'example_throws', 'example_waits'])
    expect(await off.call('example_echo', { text: 'hi' })).toBe('You said: hi')
  })
})

describe('the pictures of an answer', () => {
  const picture = { type: 'image' as const, data: 'iVBORw0KGgo=', mimeType: 'image/png' }
  const pictured = new ToolRegistry()
  pictured.add({ owner: 'example', name: 'snap', description: 'A picture', input: {}, run: () => ({ content: [{ type: 'text', text: 'here' }, picture, picture] }) })
  pictured.add({ owner: 'example', name: 'says', description: 'Words', input: {}, run: () => text('words') })

  /** A call as the agent's CLI makes it, with the id its stream gives the tool use where it says one. */
  async function called(name: string, toolUseId: string | undefined, kept: (...args: unknown[]) => Promise<void>) {
    const over = await toolsOver({ ...deps, registry: pictured, pictures: kept }, project.id)
    try {
      const client = await over.connect()
      return await client.callTool({ name, arguments: {}, ...(toolUseId === undefined ? {} : { _meta: { 'claudecode/toolUseId': toolUseId } }) })
    } finally {
      await over.close()
    }
  }

  it('are handed over with the project and the id of the call, and the answer waits for that', async () => {
    const order: string[] = []
    const handed: unknown[][] = []
    await called('example_snap', 'toolu_7', async (...args) => {
      handed.push(args)
      await new Promise((done) => setTimeout(done, 50))
      order.push('kept')
    })
    order.push('answered')
    expect(handed).toEqual([[project.id, 'toolu_7', [picture, picture]]])
    expect(order).toEqual(['kept', 'answered'])
  })

  it.each([
    ['with no id', 'example_snap', undefined],
    ['with no picture in the answer', 'example_says', 'toolu_8']
  ])('are not asked for on a call %s', async (_what, name, id) => {
    const kept = vi.fn(async () => {})
    await called(name, id, kept)
    expect(kept).not.toHaveBeenCalled()
  })

  it('that cannot be handed over change nothing of the answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const answer = await called('example_snap', 'toolu_9', async () => {
      throw new Error('no disk')
    })
    expect(answer.content).toEqual([{ type: 'text', text: 'here' }, picture, picture])
    vi.restoreAllMocks()
  })
})

describe("a tool call's signal", () => {
  /** A bare call of `waits` over HTTP, with the id the agent's CLI would give it. */
  function bare(token: string, message: unknown) {
    const req = request({
      host: '127.0.0.1', port: http.port, path: `/mcp/${project.id}`, method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', [SESSION_HEADER]: token }
    }, (res) => res.resume())
    req.on('error', () => {})
    req.end(JSON.stringify(message))
    return req
  }
  const callOf = (id: number | string) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'example_waits', arguments: {} } })
  const cancelOf = (requestId: number | string) => ({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId } })
  const mine = (): string => http.grant([`/mcp/${project.id}`])
  const started = async (count: number): Promise<void> => void (await expect.poll(() => waits.length).toBe(count))
  const pause = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 100))

  beforeEach(() => void (waits.length = 0))

  it("aborts when the SDK's client cancels the call, which it does in a request of its own", async () => {
    const client = await mcp.connect()
    const stop = new AbortController()
    const asked = client.callTool({ name: 'example_waits', arguments: {} }, undefined, { signal: stop.signal })
    asked.catch(() => {})
    await started(1)
    expect(waits[0].signal.aborted).toBe(false)
    stop.abort()
    await expect.poll(() => waits[0].signal.aborted).toBe(true)
    await expect(asked).rejects.toThrow()
  })

  it('aborts for a cancel that names it, and only it', async () => {
    const token = mine()
    bare(token, callOf(7))
    bare(token, callOf('7'))
    await started(2)
    bare(token, cancelOf(99))
    // Another session's cancel of the same number is not of this call.
    bare(mine(), cancelOf(7))
    await pause()
    expect(waits.map((one) => one.signal.aborted)).toEqual([false, false])
    bare(token, cancelOf(7))
    await expect.poll(() => waits.filter((one) => one.signal.aborted).length).toBe(1)
    await pause()
    expect(waits.filter((one) => one.signal.aborted)).toHaveLength(1)
    for (const one of waits) one.end()
  })

  it('aborts when the connection of the call is dropped', async () => {
    const req = bare(mine(), callOf(1))
    await started(1)
    req.destroy()
    await expect.poll(() => waits[0].signal.aborted).toBe(true)
  })

  it('aborts when the session ends: its token is revoked', async () => {
    const token = mine()
    const other = mine()
    bare(token, callOf(1))
    await started(1)
    bare(other, callOf(1))
    await started(2)
    http.revoke(token)
    expect(waits.map((one) => one.signal.aborted)).toEqual([true, false])
    waits[1].end()
  })

  it('does not abort for a call that was answered', async () => {
    const asked = mcp.result('example_waits')
    await started(1)
    waits[0].end()
    await asked
    await pause()
    expect(waits[0].signal.aborted).toBe(false)
  })
})
