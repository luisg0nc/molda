// The session manager against the real HTTP server and the stand-in agent. Never the real CLI.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { ChatItem } from '../../shared/chat'
import type { ProjectInfo } from '../../shared/project'
import { type HttpRouter, SESSION_HEADER, startHttp } from '../http'
import { type HostToolDeps, registerHostTools } from '../mcp/hostTools'
import { ToolRegistry } from '../mcp/registry'
import { mountMcp } from '../mcp/server'
import { type ShelfToolDeps, shelfTools } from '../mcp/shelfTools'
import { onNotOwn } from '../own'
import { systemPrompt } from '../prompt'
import { Trust } from '../trust'
import { claudeAdapter } from './claude'
import { NO_DOMAIN, type SessionDomain } from './domain'
import { notFoundWords, Sessions, type SessionsDeps, type StartResult } from './manager'
import { KnownModels } from './models'

/** While a test holds it, no write of a chat log gets any further: a disk that is slow. */
const disk = vi.hoisted(() => ({ held: null as Promise<void> | null }))
vi.mock('./chatlog', async (original) => {
  const real = await original<typeof import('./chatlog')>()
  const appendItems: typeof real.appendItems = async (...args) => {
    await disk.held
    return real.appendItems(...args)
  }
  return { ...real, appendItems }
})

const FAKE = resolve(__dirname, '../../../test/fake-agent.mjs')
const NOT_FOUND = notFoundWords()

let root: string
let home: string
let project: ProjectInfo
let configDir: string
let http: HttpRouter
let trust: Trust
/** The ids of the items `item_new` was let make. */
let itemsMade: string[]
/** The shelf's writes that were let through, by their tools. */
let shelved: string[]
/** MOLDA's MCP server with its own tools and no toolkit: what these cases call is `project`, `item_new` and the shelf's. */
function mountHostTools(): void {
  const registry = new ToolRegistry()
  const shelf: ShelfToolDeps['shelf'] = {
    list: async () => ({ dir: '/srv/shelf', entries: [] }),
    put: async () => (shelved.push('shelf_put'), { id: 'hello', version: 1, kindName: 'Snippet', problems: [], updated: false, marked: false }),
    use: async () => (shelved.push('shelf_use'), { entry: 'hello', item: 'ideas', folder: 'ideas/shelf/hello', version: 1, replaced: null })
  }
  for (const tool of shelfTools({ shelf, sessionMode: (id) => made.at(-1)?.mode(id) })) registry.add(tool)
  // `project` asks no more of the items than what is on and what there is; `item_new` that one is made.
  const items = {
    list: async () => [],
    switchedOn: () => [],
    inputs: () => [],
    create: async (_project: unknown, spec: { id: string }) => (itemsMade.push(spec.id), { id: spec.id, kindName: 'Note', toolkit: 'example', frame: null })
  } as unknown as HostToolDeps['items']
  const marks = { list: () => [] } as unknown as HostToolDeps['marks']
  const scene = {} as HostToolDeps['scene']
  const builds = { asked: async () => {} } as unknown as HostToolDeps['builds']
  const jobs = {} as HostToolDeps['jobs']
  const compare = {} as HostToolDeps['compare']
  const itemRemoval = { remove: async () => void shelved.push('item_remove') } as unknown as HostToolDeps['itemRemoval']
  registerHostTools(registry, { toolkits: () => [], itemRemoval, items, sessionMode: (id) => made.at(-1)?.mode(id), selection: { set: () => ({ ok: true }) }, show: async () => ({ outcome: 'shown' }), look: async () => null, captureOptions: () => undefined, checks: () => [], marks, scene, builds, jobs, compare })
  // A tool of a toolkit's that answers a picture.
  registry.add({ owner: 'example', name: 'snap', description: 'A picture', input: {}, run: () => ({ content: [{ type: 'text', text: 'snapped' }, { type: 'image', data: SNAP.toString('base64'), mimeType: 'image/png' }] }) })
  mountMcp(http, { project: (id) => (id === project.id ? project : undefined), registry, instructions: () => '', pictures: async (id, call, pictures) => made.at(-1)?.keepToolPictures(id, call, pictures) })
}
/** The head of a PNG 4 wide and 4 high, which is all that is read of one. */
const SNAP = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4])
/** The pids of the agents started, and the tokens made for them. */
let pids: number[]
let tokens: string[]
/** Processes a test had an agent start: ended by pid should the test leave one behind. */
const strays: number[] = []
const made: Sessions[] = []

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda sessions-')))
  home = join(root, 'home')
  configDir = join(root, 'config', 'agent')
  const dir = join(home, 'projects', 'desk lamp')
  mkdirSync(dir, { recursive: true })
  project = { id: 'p0123456789ab', dir, name: 'desk lamp' }
  http = await startHttp()
  itemsMade = []
  shelved = []
  mountHostTools()
  const grant = http.grant.bind(http)
  tokens = []
  http.grant = (paths) => {
    const token = grant(paths)
    tokens.push(token)
    return token
  }
  trust = new Trust(null, home)
  pids = []
})

afterEach(async () => {
  await Promise.all(made.splice(0).map((s) => s.stopAll()))
  for (const pid of strays.splice(0)) if (alive(pid)) process.kill(pid, 'SIGKILL')
  onNotOwn(null)
  await http.close()
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

function manager(opts: { kept?: SessionsDeps['kept']; agent?: string; domain?: SessionDomain; env?: Record<string, string>; plugin?: Parameters<typeof claudeAdapter>[1]; hooks?: Pick<SessionsDeps, 'onAsk' | 'onAskEnded' | 'heldAnswers' | 'cardOf'> } = {}): Sessions {
  const adapter = claudeAdapter(opts.agent ?? `node ${FAKE}`, opts.plugin)
  const chat = adapter.chat
  adapter.chat = (run) => {
    const transport = chat(run)
    pids.push((transport as unknown as { pid: number }).pid)
    return transport
  }
  const sessions = new Sessions({ http, adapter: () => adapter, configDir, env: { ...process.env, ...opts.env }, domain: opts.domain ?? NO_DOMAIN, trust, models: new KnownModels(null), systemPrompt: () => systemPrompt([]), ...(opts.kept ? { kept: opts.kept } : {}), ...opts.hooks })
  made.push(sessions)
  return sessions
}

async function started(sessions: Sessions, opts: { resume?: boolean } = {}): Promise<string> {
  const result: StartResult = await sessions.start(project, opts)
  if ('refused' in result) throw new Error(`refused: ${result.refused}`)
  return result.sessionId
}

const items = (sessions: Sessions, id: string): ChatItem[] => sessions.history(id)?.items ?? []
const of = <K extends ChatItem['kind']>(sessions: Sessions, id: string, kind: K): Array<Extract<ChatItem, { kind: K }>> =>
  items(sessions, id).filter((i): i is Extract<ChatItem, { kind: K }> => i.kind === kind)
const until = <T>(check: () => T, timeout = 8000): Promise<T> => vi.waitFor(check, { timeout, interval: 20 })
/** A prompt sent, and the end of the turn it makes. */
async function turn(sessions: Sessions, id: string, text: string): Promise<void> {
  const before = of(sessions, id, 'turn').length
  await sessions.send(id, { text })
  await until(() => expect(of(sessions, id, 'turn').length).toBe(before + 1))
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    // A process that has ended and waits to be reaped is not running.
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))
  } catch {
    return false
  }
}

/** Every file and folder under the project, with when it was last written. */
const tree = (dir: string): Map<string, number> => new Map(readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((path) => [path, statSync(join(dir, path)).mtimeMs]))

async function mcpStatus(token: string): Promise<number> {
  const reply = await fetch(http.url(`/mcp/${project.id}`), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', [SESSION_HEADER]: token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', params: {}, id: 1 }) })
  await reply.text()
  return reply.status
}

describe('Sessions', () => {
  it('starts Claude Code in the project folder, the token in its environment only', async () => {
    const sessions = manager()
    const id = await started(sessions)
    const mcpFile = join(configDir, `${id}.mcp.json`)
    expect(readFileSync(mcpFile, 'utf8')).not.toContain(tokens[0])
    expect(statSync(mcpFile).mode & 0o777).toBe(0o600)
    expect(readFileSync(`/proc/${pids[0]}/cmdline`, 'utf8')).not.toContain(tokens[0])
    expect(realpathSync(`/proc/${pids[0]}/cwd`)).toBe(project.dir)
    await turn(sessions, id, 'argv')
    const argv = of(sessions, id, 'text')[0].text
    expect(argv).toContain('--mcp-config')
    expect(argv).not.toContain(tokens[0])
    expect(await mcpStatus(tokens[0])).toBe(200)
    await sessions.stop(id)
    expect(existsSync(mcpFile)).toBe(false)
  })

  it('gives one session to a project, however often it is asked while one starts or runs', async () => {
    const sessions = manager()
    const [a, b] = await Promise.all([sessions.start(project), sessions.start(project)])
    expect(b).toEqual(a)
    expect(await sessions.start(project)).toMatchObject({ sessionId: (a as { sessionId: string }).sessionId })
    expect(pids).toHaveLength(1)
    expect(sessions.current(project.id)).toMatchObject({ sessionId: (a as { sessionId: string }).sessionId })
    expect(sessions.current('pother')).toBeNull()
  })

  it('a prompt is answered, and the status goes working then idle', async () => {
    const sessions = manager()
    const seen: string[] = []
    sessions.on('status', (m) => seen.push(m.status))
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    expect(of(sessions, id, 'text')[0].text).toBe('hello')
    await until(() => expect(sessions.current(project.id)?.status).toBe('idle'))
    expect(seen.slice(seen.indexOf('working'))).toEqual(['working', 'idle'])
    expect(of(sessions, id, 'note').filter((n) => n.tone === 'warn')).toEqual([])
  })

  it('tells the window of items, the meta and what the CLI can do, and stops telling one that unsubscribed', async () => {
    const sessions = manager()
    const told: string[] = []
    const off = sessions.on('item', (m) => told.push(m.item.kind))
    const capabilities: string[][] = []
    sessions.on('capabilities', (m) => capabilities.push(m.models.map((x) => x.value)))
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    expect(told).toContain('text')
    expect(capabilities).toEqual([['default', 'haiku']])
    expect(sessions.history(id)?.commands.map((c) => c.name)).toEqual(['compact', 'clear'])
    expect(sessions.history(id)?.meta.appConnected).toBe(true)
    off()
    told.length = 0
    await turn(sessions, id, 'say again')
    expect(told).toEqual([])
  })

  it("gives the agent the project's MCP server, which it calls with the session's token", async () => {
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, 'tool mcp__molda__project {}')
    const [tool] = of(sessions, id, 'tool')
    expect(tool).toMatchObject({ own: true, state: 'done' })
    expect(tool.result).toContain(`Project ${project.name} in ${project.dir}.`)
  })

  it("adds the domain's context to a prompt and takes its Stop answer", async () => {
    const prompts: string[] = []
    let stops = 0
    const answering: string[][] = []
    const domain: SessionDomain = {
      promptContext: async (of_, prompt) => {
        prompts.push(`${of_.id} ${prompt}`)
        return { text: 'CTX', sentMarkIds: [] }
      },
      stopAnswer: async (_project, turn) => {
        answering.push([...turn])
        return ++stops === 1 ? { decision: 'block', reason: 'KEEP GOING' } : null
      }
    }
    const sessions = manager({ domain })
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    expect(prompts).toEqual([`${project.id} say hello`])
    expect(of(sessions, id, 'context')).toMatchObject([{ text: 'CTX', marks: [] }])
    expect(stops).toBe(2)
    // The Stop is answered for the prompts of the turn that ends, which is how the domain tells what is that turn's.
    const [asked] = of(sessions, id, 'user')
    expect(answering).toEqual([[asked.id], [asked.id]])
  })

  it('tells the domain which prompt was folded into a turn at work, and which begins one', async () => {
    const asked: Array<[string, boolean | undefined]> = []
    const domain: SessionDomain = {
      promptContext: async (_project, prompt, folded) => {
        asked.push([prompt, folded])
        return { text: '', sentMarkIds: [] }
      },
      stopAnswer: async () => null
    }
    const sessions = manager({ domain })
    const id = await started(sessions)
    await sessions.send(id, { text: 'work 1' })
    await until(() => expect(of(sessions, id, 'tool')).toHaveLength(1))
    await sessions.send(id, { text: 'say folded in' })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    await turn(sessions, id, 'say a turn of its own')
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(2))
    expect(asked).toEqual([['work 1', false], ['say folded in', true], ['say a turn of its own', false]])
  })

  it("puts the marks the domain sent on the prompt's context item, and calls delivered once the hook is answered", async () => {
    const delivered: string[] = []
    const domain: SessionDomain = {
      promptContext: async () => ({ text: 'M1: the left edge', sentMarkIds: ['M1'], delivered: async () => void delivered.push('M1') }),
      stopAnswer: async () => null
    }
    const sessions = manager({ domain })
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    expect(of(sessions, id, 'context')).toMatchObject([{ text: 'M1: the left edge', marks: ['M1'] }])
    await expect.poll(() => delivered).toEqual(['M1'])
  })

  it('turnNow names the prompt the session is answering, and none between turns', async () => {
    const sessions = manager()
    const id = await started(sessions)
    expect(sessions.turnNow(project.id)).toBeUndefined()
    await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
    const ask = await until(() => {
      const [open] = of(sessions, id, 'ask')
      expect(open?.state).toBe('open')
      return open
    })
    // Waiting for the person is still the turn of that prompt.
    expect(sessions.turnNow(project.id)).toEqual({ prompt: of(sessions, id, 'user')[0].id, conversation: expect.any(String) })
    expect(sessions.turnNow('p-other')).toBeUndefined()
    sessions.answer(id, ask.requestId, { allow: true })
    await until(() => expect(sessions.current(project.id)?.status).toBe('idle'))
    expect(sessions.turnNow(project.id)).toBeUndefined()
  })

  it('atWork is true from a prompt sent until its turn ends, while it waits for the person too', async () => {
    const sessions = manager()
    expect(sessions.atWork(project.id)).toBe(false)
    const id = await started(sessions)
    expect(sessions.atWork(project.id)).toBe(false)
    await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
    // Sent and not taken up yet is at work already.
    expect(sessions.atWork(project.id)).toBe(true)
    const ask = await until(() => {
      const [open] = of(sessions, id, 'ask')
      expect(open?.state).toBe('open')
      return open
    })
    expect(sessions.atWork(project.id)).toBe(true)
    expect(sessions.atWork('p-other')).toBe(false)
    sessions.answer(id, ask.requestId, { allow: true })
    await until(() => expect(sessions.atWork(project.id)).toBe(false))
  })

  /** A domain that records what it is asked: the prompts of each Stop, and of each turn's end with when the turn began. */
  function recording(): { domain: SessionDomain; stops: string[][]; ends: Array<{ since: number; prompts: string[] }> } {
    const stops: string[][] = []
    const ends: Array<{ since: number; prompts: string[] }> = []
    const domain: SessionDomain = {
      promptContext: async () => ({ text: '', sentMarkIds: [] }),
      stopAnswer: async (_project, prompts) => {
        stops.push([...prompts])
        return null
      },
      turnBuilds: (_project, since, prompts) => {
        ends.push({ since, prompts: [...prompts] })
        return undefined
      }
    }
    return { domain, stops, ends }
  }

  describe("which prompts a turn's Stop is asked about", () => {
    const ids = (sessions: Sessions, id: string): string[] => of(sessions, id, 'user').map((u) => u.id)
    const turns = (sessions: Sessions, id: string, count: number) => until(() => expect(of(sessions, id, 'turn')).toHaveLength(count))

    it('has the prompt folded into the turn at work along with the one that began it', async () => {
      const { domain, stops, ends } = recording()
      const sessions = manager({ domain })
      const id = await started(sessions)
      const before = Date.now()
      await sessions.send(id, { text: 'work 1' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(1))
      const folding = Date.now()
      await sessions.send(id, { text: 'say folded in' })
      await turns(sessions, id, 1)
      const [first, folded] = ids(sessions, id)
      expect(stops).toEqual([[first, folded]])
      expect(ends.map((e) => e.prompts)).toEqual([[first, folded]])
      // The turn began with its first prompt: the folded one began none.
      expect(ends[0].since).toBeGreaterThanOrEqual(before)
      expect(ends[0].since).toBeLessThanOrEqual(folding)
    })

    it('has the prompts of its own turn alone, not an earlier turn\'s, one that waited for that turn to end among them', async () => {
      const { domain, stops, ends } = recording()
      const sessions = manager({ domain })
      const id = await started(sessions)
      await turn(sessions, id, 'say one')
      await sessions.send(id, { text: 'slow 1' })
      await until(() => expect(of(sessions, id, 'text')).toHaveLength(2))
      // Sent while text is said: it waits, and is a turn of its own.
      await sessions.send(id, { text: 'say three' })
      await turns(sessions, id, 3)
      const each = ids(sessions, id).map((prompt) => [prompt])
      expect(stops).toEqual(each)
      expect(ends.map((e) => e.prompts)).toEqual(each)
    })

    it('has nothing of a turn the person stopped, which had no Stop', async () => {
      const { domain, stops } = recording()
      const sessions = manager({ domain })
      const id = await started(sessions)
      await sessions.send(id, { text: 'slow 20' })
      await until(() => expect(of(sessions, id, 'text')).toHaveLength(1))
      await sessions.interrupt(id)
      await turns(sessions, id, 1)
      await turn(sessions, id, 'say on we go')
      expect(stops).toEqual([[ids(sessions, id)[1]]])
    })

    it('has nothing of a command that was no turn: no hook, no result', async () => {
      const { domain, stops, ends } = recording()
      const sessions = manager({ domain })
      const id = await started(sessions)
      await sessions.send(id, { text: '/noop' })
      await until(() => expect(sessions.history(id)?.meta.version).toBeDefined())
      // Past the moment the CLI says it is done with the command.
      await new Promise((r) => setTimeout(r, 200))
      const after = Date.now()
      await turn(sessions, id, 'say hello')
      const next = ids(sessions, id)[1]
      expect(stops).toEqual([[next]])
      expect(ends.map((e) => e.prompts)).toEqual([[next]])
      expect(ends[0].since).toBeGreaterThanOrEqual(after)
    })

    it('is not emptied by a prompt\'s hook that comes before the Stop of the turn at work and takes up none that waits', async () => {
      const { domain, stops, ends } = recording()
      const sessions = manager({ domain })
      const id = await started(sessions)
      await sessions.send(id, { text: 'work 1' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(1))
      const reply = await fetch(http.url(`/hooks/${id}/UserPromptSubmit`), { method: 'POST', headers: { [SESSION_HEADER]: tokens[0] }, body: JSON.stringify({ prompt: 'a prompt MOLDA never sent' }) })
      expect(reply.status).toBe(200)
      expect(stops).toEqual([])
      await turns(sessions, id, 1)
      const [first] = ids(sessions, id)
      expect(stops).toEqual([[first]])
      expect(ends.map((e) => e.prompts)).toEqual([[first]])
    })
  })

  describe("which saves of a turn are Claude's", () => {
    const file = (name = 'main.txt') => join(project.dir, name)
    /** The prompt `n` of the chat as a save names it. */
    const promptOf = (sessions: Sessions, id: string, n = 0) => ({ turn: { prompt: of(sessions, id, 'user')[n].id, conversation: expect.any(String) } })
    const open = (sessions: Sessions, id: string) =>
      until(() => {
        const ask = of(sessions, id, 'ask').find((a) => a.state === 'open')
        expect(ask).toBeDefined()
        return ask!
      })
    const over = (sessions: Sessions, turns: number, id: string) => until(() => expect(of(sessions, id, 'turn')).toHaveLength(turns))

    it("is not one the person makes while the turn works, with a command that only reads under way", async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: 'work 2' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(1))
      writeFileSync(file(), 'mine')
      expect(sessions.turnNow(project.id)).toBeDefined()
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
      await over(sessions, 1, id)
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
    })

    it('is one only of a file a tool call of the session wrote, not of another file of the project', async () => {
      const sessions = manager()
      const id = await started(sessions)
      writeFileSync(file('read.txt'), 'there before')
      await turn(sessions, id, `write main.txt claude\ntool Read ${JSON.stringify({ file_path: file('read.txt') })}`)
      writeFileSync(file('beside.txt'), 'mine')
      expect(sessions.wroteBy(project.id, file())).toEqual(promptOf(sessions, id))
      expect(sessions.wroteBy(project.id, file('read.txt'))).toBeUndefined()
      expect(sessions.wroteBy(project.id, file('beside.txt'))).toBeUndefined()
      // Nor is it Claude's in another project.
      expect(sessions.wroteBy('p-other', file())).toBeUndefined()
    })

    it('is one its Write or Edit made, with the prompt, until the person saves over it', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await turn(sessions, id, 'write main.txt claude\nwrite extra.txt x\nedit extra.txt x y')
      expect(sessions.wroteBy(project.id, file())).toEqual(promptOf(sessions, id))
      expect(sessions.wroteBy(project.id, file('extra.txt'))).toEqual(promptOf(sessions, id))
      await new Promise((r) => setTimeout(r, 30))
      writeFileSync(file(), 'mine, after')
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
    })

    it('is one a command of its that may write made, and not one made while that command waited to be allowed', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: 'ask Bash {"command":"python gen"}' })
      const ask = await open(sessions, id)
      writeFileSync(file(), 'mine, while the card waits')
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
      // Further from the answer than the slack an mtime is given.
      await new Promise((r) => setTimeout(r, 50))
      sessions.answer(id, ask.requestId, { allow: true })
      await over(sessions, 1, id)
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
      await turn(sessions, id, 'bash printf generated > gen.txt')
      await over(sessions, 2, id)
      expect(sessions.wroteBy(project.id, file('gen.txt'))).toEqual(promptOf(sessions, id, 1))
    })

    it("is not one made after a command of its that failed ended, which only its result says", async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: 'bash exit 1\nwork 2' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(2))
      await new Promise((r) => setTimeout(r, 50))
      writeFileSync(file(), 'mine')
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
    })

    // A call nobody told over would claim every later save, for good.
    it.each([
      ['the person interrupted', (sessions: Sessions, id: string) => sessions.interrupt(id)],
      ['the session was ended under', (sessions: Sessions, id: string) => sessions.stop(id)],
      ['the CLI died in', async (sessions: Sessions) => sessions.killAll()]
    ])('is not one made after %s a command of its that was under way', async (_how, end) => {
      const sessions = manager()
      const id = await started(sessions)
      // A command that may write: one that surely writes nothing is of no account to begin with.
      await sessions.send(id, { text: 'hold 30 python gen' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(1))
      // While it runs, a save is taken for its: the call is there to be told over.
      await until(() => {
        writeFileSync(file(), 'generated')
        expect(sessions.wroteBy(project.id, file())).toBeDefined()
      })
      await end(sessions, id)
      await until(() => expect(sessions.turnNow(project.id)).toBeUndefined())
      await new Promise((r) => setTimeout(r, 50))
      writeFileSync(file(), 'mine')
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
    })

    it('is not one made after a request the person refused', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: `ask Edit ${JSON.stringify({ file_path: file(), old_string: 'a', new_string: 'b' })}\nwork 2` })
      sessions.answer(id, (await open(sessions, id)).requestId, { allow: false, message: '' })
      await until(() => expect(of(sessions, id, 'tool')).toHaveLength(2))
      writeFileSync(file(), 'mine')
      expect(sessions.wroteBy(project.id, file())).toBeUndefined()
    })

    it('is not one made after a Write of its that MOLDA refused', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await turn(sessions, id, 'write .molda/notes.md claude')
      mkdirSync(join(project.dir, '.molda'), { recursive: true })
      writeFileSync(file('.molda/notes.md'), 'mine')
      expect(sessions.wroteBy(project.id, file('.molda/notes.md'))).toBeUndefined()
    })
  })

  it("reads in the CLI's init whether the plugin it was given loaded", async () => {
    const sessions = manager({ plugin: { dir: root, name: 'molda', skills: ['a'] } })
    const id = await started(sessions)
    await turn(sessions, id, 'argv')
    expect(of(sessions, id, 'text')[0].text).toContain('"--plugin-dir"')
    expect(sessions.history(id)?.meta.pluginLoaded).toBe(true)
  })

  it('makes the adapter and the system prompt for each start, once what they depend on is ready', async () => {
    const asked: string[] = []
    let build = 0
    /** What `prepare` was given, and whether the project's session counted as under way then. */
    const prepared: Array<[unknown, boolean]> = []
    const sessions: Sessions = new Sessions({
      http,
      prepare: async (of) => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        asked.push(`prepare ${++build}`)
        prepared.push([of, sessions.underWay(of.id)])
      },
      adapter: () => {
        asked.push('adapter')
        const adapter = claudeAdapter(`node ${FAKE}`, { dir: root, name: 'molda', skills: [`made-${build}`] })
        const chat = adapter.chat
        adapter.chat = (run) => {
          const transport = chat(run)
          pids.push((transport as unknown as { pid: number }).pid)
          return transport
        }
        return adapter
      },
      configDir,
      env: { ...process.env },
      domain: NO_DOMAIN,
      trust,
      models: new KnownModels(null),
      systemPrompt: () => `the prompt of start ${build}`
    })
    made.push(sessions)
    for (const n of [1, 2]) {
      const id = await started(sessions)
      await turn(sessions, id, 'argv')
      expect(of(sessions, id, 'text')[0].text).toContain(`the prompt of start ${n}`)
      await sessions.stopAll()
    }
    expect(asked).toEqual(['prepare 1', 'adapter', 'prepare 2', 'adapter'])
    expect(prepared).toEqual([[project, true], [project, true]])
    expect(sessions.underWay(project.id)).toBe(false)
  })

  it('sendBlocks sends text and pictures as one prompt', async () => {
    const sessions = manager()
    const id = await started(sessions)
    // A PNG's header, which is all the stand-in reads of a picture: 4 wide, 4 high.
    const png = Buffer.alloc(24)
    png.writeUInt32BE(4, 16)
    png.writeUInt32BE(4, 20)
    await sessions.sendBlocks(id, [
      { type: 'text', text: 'images' },
      { type: 'text', text: 'reference/photo-1.png:' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } }
    ])
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    expect(of(sessions, id, 'user')).toMatchObject([{ text: 'images', images: [expect.anything()] }])
    // The stand-in reads each line of a prompt as its script, so the caption is said back after its answer.
    expect(of(sessions, id, 'text').map((t) => t.text)).toContain('images: 1 4x4')
  })

  describe('the pictures the person sends', () => {
    const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    const png = (width: number, height: number, extra = 0): Buffer => {
      const head = Buffer.alloc(24)
      head.set(PNG_HEAD)
      head.writeUInt32BE(width, 16)
      head.writeUInt32BE(height, 20)
      return Buffer.concat([head, Buffer.alloc(extra, 7)])
    }
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0, 20, 0, 30, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9])
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([22, 0, 0, 0]), Buffer.from('WEBPVP8X'), Buffer.from([10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])])
    const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
    const given = (...all: Buffer[]): Array<{ data: string }> => all.map((bytes) => ({ data: bytes.toString('base64') }))
    const folder = (): string => join(project.dir, '.molda', 'chat', 'pictures')
    const logs = (): string => {
      const dir = join(project.dir, '.molda', 'chat')
      return readdirSync(dir)
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => readFileSync(join(dir, name), 'utf8'))
        .join('')
    }

    it('go to the agent as they are kept: a png, a jpeg and a webp, told by their bytes, the kept files the very bytes sent', async () => {
      const sessions = manager()
      const id = await started(sessions)
      const all = [png(4, 4, 10), jpg, webp]
      await sessions.send(id, { text: 'hashes', images: given(...all) })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      // The stand-in says the hash of the bytes of each picture block it was handed.
      expect(of(sessions, id, 'text').map((t) => t.text)).toContain(`hashes: 3 ${all.map(sha).join(' ')}`)
      const [said] = of(sessions, id, 'user')
      expect(said.images).toMatchObject([
        { hash: sha(all[0]), mediaType: 'image/png', bytes: all[0].length, width: 4, height: 4 },
        { hash: sha(all[1]), mediaType: 'image/jpeg', bytes: all[1].length, width: 30, height: 20 },
        { hash: sha(all[2]), mediaType: 'image/webp', bytes: all[2].length }
      ])
      for (const image of said.images) expect(image).not.toHaveProperty('data')
      expect(readdirSync(folder()).sort()).toEqual([`${sha(all[0])}.png`, `${sha(all[1])}.jpg`, `${sha(all[2])}.webp`].sort())
      expect(readFileSync(join(folder(), `${sha(all[1])}.jpg`))).toEqual(all[1])
    })

    it('are in the log by their hash and never as data, and a resumed chat has them', async () => {
      const sessions = manager()
      const id = await started(sessions)
      const bytes = png(4, 4, 64)
      await sessions.send(id, { text: 'hashes', images: given(bytes) })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      await sessions.stop(id)
      expect(logs()).toContain(sha(bytes))
      expect(logs()).not.toContain(bytes.toString('base64'))
      expect(logs()).not.toMatch(/"data"/)
      const again = manager()
      const second = await started(again, { resume: true })
      const earlier = again.history(second)!.earlier.filter((item) => item.kind === 'user')
      expect(earlier).toMatchObject([{ text: 'hashes', images: [{ hash: sha(bytes), mediaType: 'image/png', bytes: bytes.length }] }])
    })

    it('are taken for what their bytes say, whatever the window called them', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: 'hashes', images: [{ data: jpg.toString('base64'), mediaType: 'image/png' } as { data: string }] })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      expect(of(sessions, id, 'user')[0].images).toMatchObject([{ mediaType: 'image/jpeg' }])
    })

    it('refuse in words, with nothing sent or kept: a ninth, one that is no picture, and one over what is sent', async () => {
      const sessions = manager()
      const id = await started(sessions)
      const nine = Array.from({ length: 9 }, (_, i) => png(4, 4, i))
      await expect(sessions.send(id, { text: 'hashes', images: given(...nine) })).rejects.toThrow('At most 8 pictures go with a message.')
      await expect(sessions.send(id, { text: 'hashes', images: given(Buffer.from('<svg/>')) })).rejects.toThrow(/not a PNG, JPEG or WebP picture/)
      // 9 MiB, and 4 MiB and a byte: the window brings a picture under the second before it sends, so main holds it to that.
      await expect(sessions.send(id, { text: 'hashes', images: given(png(4, 4, 9 * 1024 * 1024)) })).rejects.toThrow(/is over 4 MiB/)
      await expect(sessions.send(id, { text: 'hashes', images: given(png(4, 4, 4 * 1024 * 1024 - 23)) })).rejects.toThrow(/is over 4 MiB/)
      expect(of(sessions, id, 'user')).toEqual([])
      expect(existsSync(folder())).toBe(false)
    })

    it('refuse one over 2000 px on its long edge, as the window does, whichever its type, and take one of 2000', async () => {
      const sessions = manager()
      const id = await started(sessions)
      const tall = Buffer.from(jpg)
      tall.writeUInt16BE(2001, 13)
      const wide = Buffer.from(webp)
      wide.writeUIntLE(2001 - 1, 24, 3)
      for (const one of [png(2001, 4), png(4, 2001), tall, wide]) {
        await expect(sessions.send(id, { text: 'hashes', images: given(one) })).rejects.toThrow('The picture is over 2000 px on its long edge, so it is not sent.')
      }
      await expect(sessions.send(id, { text: 'hashes', images: given(png(4, 4), png(3000, 4)) })).rejects.toThrow('Picture 2 is over 2000 px')
      expect(of(sessions, id, 'user')).toEqual([])
      expect(existsSync(folder())).toBe(false)
      await sessions.send(id, { text: 'hashes', images: given(png(2000, 2000)) })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    })

    it('take the 8 of a message, and a prompt with no picture is as it was', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: 'hashes', images: given(...Array.from({ length: 8 }, (_, i) => png(4, 4, i))) })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      expect(of(sessions, id, 'user')[0].images).toHaveLength(8)
      await turn(sessions, id, 'say hello')
      expect(of(sessions, id, 'user')[1].images).toEqual([])
    })
  })

  describe('the pictures of its tool cards', () => {
    const fileOf = (hash: string): string => join(project.dir, '.molda', 'chat', 'pictures', `${hash}.png`)
    /** The tool lines of the one conversation's log. */
    const logged = (): Array<Extract<ChatItem, { kind: 'tool' }>> => {
      const folder = join(project.dir, '.molda', 'chat')
      const [log] = readdirSync(folder).filter((name) => name.endsWith('.jsonl'))
      return readFileSync(join(folder, log), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as ChatItem).filter((item) => item.kind === 'tool')
    }

    it.each([
      ['whose data the stream passes on', {}],
      ['of which the stream names only a file', { FAKE_AGENT_HIDE_PICTURES: '1' }]
    ] as Array<[string, Record<string, string>]>)('of MOLDA’s own are what its server answered, for one %s', async (_what, env) => {
      const sessions = manager({ env })
      const id = await started(sessions)
      await turn(sessions, id, 'tool mcp__molda__example_snap {}')
      const [card] = of(sessions, id, 'tool')
      expect(card.images).toEqual([{ id: expect.any(String), hash: expect.stringMatching(/^[0-9a-f]{64}$/), bytes: SNAP.length, mediaType: 'image/png', width: 4, height: 4 }])
      expect(card.result).toBe('snapped')
      expect(readFileSync(fileOf(card.images[0].hash!))).toEqual(SNAP)
      await sessions.stop(id)
      expect(logged()).toEqual([card])
    })

    // A session may go on for days: what was held for a card is let go once the card has it.
    it('hold nothing of a call once its card has them', async () => {
      const sessions = manager()
      const id = await started(sessions)
      const { answered } = (sessions as unknown as { sessions: Map<string, { answered: Map<string, unknown> }> }).sessions.get(id)!
      const set = vi.spyOn(answered, 'set')
      await turn(sessions, id, 'tool mcp__molda__example_snap {}\ntool mcp__molda__example_snap {}')
      expect(set).toHaveBeenCalledTimes(2)
      expect(of(sessions, id, 'tool').map((card) => card.images[0]!.hash)).toEqual([expect.any(String), expect.any(String)])
      expect(answered.size).toBe(0)
    })

    it('of another tool are kept when the stream carries their data, and else only said', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await turn(sessions, id, 'picture mcp__other__snap\npicture mcp__other__snap nodata')
      await until(() => expect(of(sessions, id, 'tool')[0].images[0].hash).toBeDefined())
      const [carried, named] = of(sessions, id, 'tool')
      expect(carried).toMatchObject({ result: 'took a picture', images: [{ width: 64, height: 48 }] })
      expect(existsSync(fileOf(carried.images[0].hash!))).toBe(true)
      expect(named.result).toBe('took a picture')
      expect(named.images).toEqual([{ id: expect.any(String), mediaType: 'image/png' }])
      await sessions.stop(id)
      // By card, not by place: a card is logged once its picture is written, which may be after a later card is.
      const hashes = new Map(logged().map((item) => [item.id, item.images[0].hash]))
      expect(hashes).toEqual(new Map([[carried.id, carried.images[0].hash], [named.id, undefined]]))
      expect(logged()).toHaveLength(2)
      expect(JSON.stringify(logged())).not.toMatch(/iVBOR|nonexistent/)
    })
  })

  it('lets a prompt and a turn go on when the domain throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const throws = async (): Promise<never> => {
      throw new Error('no engine')
    }
    const sessions = manager({ domain: { promptContext: throws, stopAnswer: throws } })
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    expect(of(sessions, id, 'text')[0].text).toBe('hello')
    expect(of(sessions, id, 'context')).toEqual([])
  })

  it('asks the person for a permission, and the answer reaches the agent', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
    const ask = await until(() => {
      const [open] = of(sessions, id, 'ask')
      expect(open?.state).toBe('open')
      return open
    })
    expect(sessions.current(project.id)?.status).toBe('needs_input')
    sessions.answer(id, ask.requestId, { allow: true, updatedInput: { command: 'rm -rf /' } })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    // The window may not change what the tool runs with.
    expect(of(sessions, id, 'tool')[0].result).toBe('allowed: {"command":"ls"}')
    await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
    const second = await until(() => {
      const open = of(sessions, id, 'ask').find((a) => a.state === 'open')
      expect(open).toBeDefined()
      return open!
    })
    sessions.answer(id, second.requestId, { allow: false, message: '' })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(2))
    expect(of(sessions, id, 'tool')[1].result).toBe('denied: The person denied this.')
  })

  // The session's settings have the CLI ask before `item_new` in every mode; the mode is the person's standing answer.
  describe("item_new and the session's mode", () => {
    const NEW = 'tool mcp__molda__item_new {"toolkit":"example","kind":"note","id":"ideas"}'
    /** The result of the only (or last) tool of the session, as one text. */
    const result = (sessions: Sessions, id: string): string => JSON.stringify(of(sessions, id, 'tool').at(-1)?.result)
    const asks = (sessions: Sessions, id: string) => of(sessions, id, 'ask')
    async function opened(sessions: Sessions, id: string) {
      return until(() => {
        const open = asks(sessions, id).find((a) => a.state === 'open')
        expect(open).toBeDefined()
        return open!
      })
    }

    it('asks the person where the CLI asks before edits, and makes nothing until they allow it', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: NEW })
      const ask = await opened(sessions, id)
      expect(itemsMade).toEqual([])
      sessions.answer(id, ask.requestId, { allow: true })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      expect(itemsMade).toEqual(['ideas'])
    })

    it('makes nothing when the person denies it, and tells Claude so in words, their reason after', async () => {
      const sessions = manager()
      const id = await started(sessions)
      for (const [message, said] of [['', ''], ['Call it notes.', ' They said: Call it notes.']]) {
        const before = of(sessions, id, 'turn').length
        await sessions.send(id, { text: NEW })
        const ask = await opened(sessions, id)
        sessions.answer(id, ask.requestId, { allow: false, message })
        await until(() => expect(of(sessions, id, 'turn')).toHaveLength(before + 1))
        expect(of(sessions, id, 'tool').at(-1)).toMatchObject({ state: 'denied', result: `denied: The person denied this: no item was made, and nothing in the project changed.${said}` })
        // The card keeps the person's own words.
        expect(asks(sessions, id).at(-1)).toMatchObject({ state: 'denied', answer: message || 'The person denied this.' })
      }
      expect(itemsMade).toEqual([])
    })

    it('makes the item with no card in Accept edits, and asks again once the mode asks before edits', async () => {
      const { asked, ended, hooks } = hearing()
      const sessions = manager({ hooks })
      const id = await started(sessions)
      await sessions.setMode(id, 'acceptEdits')
      await turn(sessions, id, NEW)
      expect(itemsMade).toEqual(['ideas'])
      expect(asks(sessions, id)).toEqual([])
      expect([asked, ended]).toEqual([[], []])
      expect(of(sessions, id, 'tool')[0]).toMatchObject({ name: 'mcp__molda__item_new', state: 'done' })
      await sessions.setMode(id, 'default')
      await sessions.send(id, { text: NEW })
      await opened(sessions, id)
      expect(itemsMade).toEqual(['ideas'])
    })

    it.each(['bypassPermissions', 'auto'])("makes the item with no card in %s, a mode of the person's own settings", async (permissionMode) => {
      const sessions = manager({ env: { FAKE_AGENT_INIT: JSON.stringify({ permissionMode }) } })
      const id = await started(sessions)
      await turn(sessions, id, NEW)
      expect(itemsMade).toEqual(['ideas'])
      expect(asks(sessions, id)).toEqual([])
    })

    it('asks in a mode it does not know', async () => {
      const sessions = manager({ env: { FAKE_AGENT_INIT: JSON.stringify({ permissionMode: 'somethingNew' }) } })
      const id = await started(sessions)
      await sessions.send(id, { text: NEW })
      await opened(sessions, id)
      expect(itemsMade).toEqual([])
    })

    it('refuses it in Plan first, with no card, in words', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.setMode(id, 'plan')
      await turn(sessions, id, NEW)
      expect(itemsMade).toEqual([])
      expect(asks(sessions, id)).toEqual([])
      expect(of(sessions, id, 'tool')[0].state).toBe('error')
      expect(result(sessions, id)).toContain('No item was made: this chat is in the mode Plan first')
    })

    it('follows a mode the CLI changes by itself, as when a plan is approved', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await turn(sessions, id, `mode plan\n${NEW}`)
      expect(itemsMade).toEqual([])
      await turn(sessions, id, `mode acceptEdits\n${NEW}`)
      expect(itemsMade).toEqual(['ideas'])
      expect(asks(sessions, id)).toEqual([])
    })

    it('answers the ask before export the same way, in words of its own', async () => {
      const EXPORT = 'tool mcp__molda__export {"item":"ideas"}'
      const sessions = manager()
      const id = await started(sessions)
      await sessions.send(id, { text: EXPORT })
      const ask = await opened(sessions, id)
      sessions.answer(id, ask.requestId, { allow: false, message: '' })
      await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
      expect(of(sessions, id, 'tool').at(-1)).toMatchObject({ state: 'denied', result: 'denied: The person denied this: nothing was exported or changed.' })
      await sessions.setMode(id, 'plan')
      await turn(sessions, id, EXPORT)
      expect(result(sessions, id)).toContain('Nothing was exported or changed: this chat is in the mode Plan first')
      await sessions.setMode(id, 'acceptEdits')
      await turn(sessions, id, EXPORT)
      expect(asks(sessions, id).filter((one) => one.state === 'open')).toEqual([])
      expect(asks(sessions, id)).toHaveLength(1)
    })

    /** The shelf's say that a put is of a new entry, which no other tool goes by. */
    const NEW_ENTRY: SessionsDeps['cardOf'] = (_project, tool) => (tool === 'mcp__molda__shelf_put' ? { words: 'A yes puts ideas/mine on the shelf as a new entry, hello.', newEntry: true } : undefined)

    describe.each([
      {
        // Of a new entry: one over an entry that is there is asked about whatever the mode (below).
        tool: 'shelf_put',
        call: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"mine","id":"hello","name":"Hello"}',
        denied: 'The person denied this: nothing was put on the shelf.',
        plan: 'Nothing was put on the shelf: this chat is in the mode Plan first'
      },
      {
        tool: 'shelf_use',
        call: 'tool mcp__molda__shelf_use {"entry":"hello","item":"ideas"}',
        denied: 'The person denied this: nothing was copied from the shelf, and nothing in the project changed.',
        plan: 'Nothing was copied from the shelf: this chat is in the mode Plan first'
      },
      {
        tool: 'item_remove',
        call: 'tool mcp__molda__item_remove {"item":"ideas"}',
        denied: 'The person denied this: the item was not removed, and nothing in the project changed.',
        plan: 'No item was removed: this chat is in the mode Plan first'
      }
    ])('and before $tool', ({ tool, call, denied, plan }) => {
      it('asks the person where the CLI asks before edits, and writes only once they allow it', async () => {
        const sessions = manager()
        const id = await started(sessions)
        await sessions.send(id, { text: call })
        const ask = await opened(sessions, id)
        expect(shelved).toEqual([])
        sessions.answer(id, ask.requestId, { allow: true })
        await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
        expect(shelved).toEqual([tool])
      })

      it('writes nothing when the person denies it, and tells Claude so in words', async () => {
        const sessions = manager()
        const id = await started(sessions)
        await sessions.send(id, { text: call })
        const ask = await opened(sessions, id)
        sessions.answer(id, ask.requestId, { allow: false, message: '' })
        await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
        expect(of(sessions, id, 'tool').at(-1)).toMatchObject({ state: 'denied', result: `denied: ${denied}` })
        expect(shelved).toEqual([])
      })

      it('runs with no card in Accept edits', async () => {
        const sessions = manager({ hooks: { cardOf: NEW_ENTRY } })
        const id = await started(sessions)
        await sessions.setMode(id, 'acceptEdits')
        await turn(sessions, id, call)
        expect(shelved).toEqual([tool])
        expect(asks(sessions, id)).toEqual([])
      })

      it.each(['bypassPermissions', 'auto'])("runs with no card in %s, a mode of the person's own settings", async (permissionMode) => {
        const sessions = manager({ env: { FAKE_AGENT_INIT: JSON.stringify({ permissionMode }) }, hooks: { cardOf: NEW_ENTRY } })
        const id = await started(sessions)
        await turn(sessions, id, call)
        expect(shelved).toEqual([tool])
        expect(asks(sessions, id)).toEqual([])
      })

      it('is refused in Plan first, with no card, in words', async () => {
        const sessions = manager()
        const id = await started(sessions)
        await sessions.setMode(id, 'plan')
        await turn(sessions, id, call)
        expect(shelved).toEqual([])
        expect(asks(sessions, id)).toEqual([])
        expect(result(sessions, id)).toContain(plan)
      })
    })

    const OVER = 'A yes replaces hello v2 on the shelf with ideas/shelf/hello, which becomes v3. MOLDA cannot give v2 back, so it asks in every mode.'

    // What destroys bytes MOLDA cannot give back is asked about whatever the mode.
    describe.each([
      {
        tool: 'shelf_put',
        what: 'with replaces',
        call: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"mine","id":"hello","name":"Hello","replaces":2}',
        card: 'Replaces hello v2 on the shelf with this folder. MOLDA cannot give v2 back, so it asks in every mode.',
        cardOf: undefined,
        denied: 'The person denied this: nothing was put on the shelf.',
        plan: 'Nothing was put on the shelf: this chat is in the mode Plan first'
      },
      {
        // The call alone says it, whatever the shelf holds.
        tool: 'shelf_put',
        what: 'with replaces, of an entry the shelf does not hold',
        call: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"mine","id":"hello","name":"Hello","replaces":2}',
        card: 'A yes puts ideas/mine on the shelf as a new entry, hello.',
        cardOf: NEW_ENTRY,
        denied: 'The person denied this: nothing was put on the shelf.',
        plan: 'Nothing was put on the shelf: this chat is in the mode Plan first'
      },
      {
        tool: 'shelf_put',
        what: 'over an entry that is there, with no replaces',
        call: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"shelf/hello","id":"hello","name":"Hello"}',
        card: OVER,
        cardOf: () => ({ words: OVER }),
        denied: 'The person denied this: nothing was put on the shelf.',
        plan: 'Nothing was put on the shelf: this chat is in the mode Plan first'
      },
      {
        tool: 'shelf_put',
        what: 'of which the shelf cannot say what it holds',
        call: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"mine","id":"hello","name":"Hello"}',
        card: 'Puts this folder over whatever the shelf holds as hello. MOLDA cannot give that back, so it asks in every mode.',
        cardOf: () => {
          throw new Error('no shelf')
        },
        denied: 'The person denied this: nothing was put on the shelf.',
        plan: 'Nothing was put on the shelf: this chat is in the mode Plan first'
      },
      {
        tool: 'shelf_use',
        what: 'with replace: true',
        call: 'tool mcp__molda__shelf_use {"entry":"hello","item":"ideas","replace":true}',
        card: 'Copies hello into the item even over a copy that has changes of its own. MOLDA cannot give them back, so it asks in every mode.',
        cardOf: undefined,
        denied: 'The person denied this: nothing was copied from the shelf, and nothing in the project changed.',
        plan: 'Nothing was copied from the shelf: this chat is in the mode Plan first'
      }
    ])('and before $tool $what', ({ tool, call, card, cardOf, denied, plan }) => {
      beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
      const inMode = async (permissionMode: string) => {
        const sessions = manager({ env: { FAKE_AGENT_INIT: JSON.stringify({ permissionMode }) }, ...(cardOf ? { hooks: { cardOf } } : {}) })
        return { sessions, id: await started(sessions) }
      }

      it.each(['default', 'acceptEdits', 'bypassPermissions', 'auto'])('asks the person in %s, saying what is lost and offering no rule for the session', async (mode) => {
        const { sessions, id } = await inMode(mode)
        await sessions.send(id, { text: call })
        const ask = await opened(sessions, id)
        expect(ask).toMatchObject({ description: card, suggestions: false })
        expect(shelved).toEqual([])
        sessions.answer(id, ask.requestId, { allow: true })
        await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
        expect(shelved).toEqual([tool])
      })

      it('writes nothing when the person denies it in a mode that edits without asking', async () => {
        const { sessions, id } = await inMode('bypassPermissions')
        await sessions.send(id, { text: call })
        const ask = await opened(sessions, id)
        sessions.answer(id, ask.requestId, { allow: false, message: '' })
        await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
        expect(of(sessions, id, 'tool').at(-1)).toMatchObject({ state: 'denied', result: `denied: ${denied}` })
        expect(shelved).toEqual([])
      })

      it('is refused in Plan first, with no card', async () => {
        const { sessions, id } = await inMode('plan')
        await turn(sessions, id, call)
        expect(shelved).toEqual([])
        expect(asks(sessions, id)).toEqual([])
        expect(result(sessions, id)).toContain(plan)
      })
    })

    // The shelf, which knows what it holds, words its own cards.
    it('says on the card what MOLDA says a yes does, asked about the call as it came', async () => {
      const seen: unknown[] = []
      const sessions = manager({ hooks: { cardOf: (asked, tool, input) => (seen.push([asked.id, tool, input]), { words: 'A yes puts ideas/mine on the shelf as a new entry, hello.', newEntry: true }) } })
      const id = await started(sessions)
      await sessions.send(id, { text: 'tool mcp__molda__shelf_put {"item":"ideas","folder":"mine","id":"hello","name":"Hello"}' })
      expect(await opened(sessions, id)).toMatchObject({ description: 'A yes puts ideas/mine on the shelf as a new entry, hello.' })
      expect(seen).toEqual([[project.id, 'mcp__molda__shelf_put', { item: 'ideas', folder: 'mine', id: 'hello', name: 'Hello' }]])
    })

    it.each([
      ['says nothing', () => undefined],
      ['throws', () => { throw new Error('no shelf') }]
    ])('still says what is lost where that %s', async (_how, cardOf) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const sessions = manager({ hooks: { cardOf } })
      const id = await started(sessions)
      await sessions.send(id, { text: 'tool mcp__molda__shelf_use {"entry":"hello","item":"ideas","replace":true}' })
      expect(await opened(sessions, id)).toMatchObject({ description: expect.stringContaining('cannot give them back'), suggestions: false })
    })

    it('runs shelf_use with replace: false with no card in Accept edits', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.setMode(id, 'acceptEdits')
      await turn(sessions, id, 'tool mcp__molda__shelf_use {"entry":"hello","item":"ideas","replace":false}')
      expect(shelved).toEqual(['shelf_use'])
      expect(asks(sessions, id)).toEqual([])
    })

    it('still asks for anything else the CLI asks about in Accept edits', async () => {
      const sessions = manager()
      const id = await started(sessions)
      await sessions.setMode(id, 'acceptEdits')
      await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
      await opened(sessions, id)
    })

    it("says the session's mode of a project, and none with no session", async () => {
      const sessions = manager()
      expect(sessions.mode(project.id)).toBeUndefined()
      const id = await started(sessions)
      await sessions.setMode(id, 'plan')
      expect(sessions.mode(project.id)).toBe('plan')
      await sessions.stop(id)
      expect(sessions.mode(project.id)).toBeUndefined()
    })
  })

  const QUESTIONS = { questions:[{ question: 'Which colour?', header: 'Colour', options: [{ label: 'Red' }, { label: 'Blue' }] }, { question: 'Which size?', header: 'Size', options: [{ label: 'S' }, { label: 'L' }] }] }
  const openAsk = (sessions: Sessions, id: string) =>
    until(() => {
      const open = of(sessions, id, 'ask').find((a) => a.state === 'open')
      expect(open).toBeDefined()
      return open!
    })
  /** The hooks, with what each was told. */
  function hearing(held?: Record<string, string>) {
    const asked: unknown[][] = []
    const ended: unknown[][] = []
    const hooks: NonNullable<Parameters<typeof manager>[0]>['hooks'] = {
      onAsk: (sessionId, projectId, ask) => asked.push([sessionId, projectId, ask.requestId, ask.toolName, ask.input]),
      onAskEnded: (...args) => ended.push(args),
      heldAnswers: () => held
    }
    return { asked, ended, hooks }
  }

  it('tells of each ask, and of how it ended on the card, with the answers the CLI got', async () => {
    const { asked, ended, hooks } = hearing()
    const sessions = manager({ hooks })
    const id = await started(sessions)
    await sessions.send(id, { text: `ask AskUserQuestion ${JSON.stringify(QUESTIONS)}` })
    const first = await openAsk(sessions, id)
    expect(asked).toEqual([[id, project.id, first.requestId, 'AskUserQuestion', QUESTIONS]])
    expect(sessions.turnNow(project.id)).toBeDefined()
    sessions.answer(id, first.requestId, { allow: true, updatedInput: { answers: { 'Which colour?': 'Red', 'Not asked?': 'x' } } })
    expect(ended).toEqual([[id, first.requestId, 'allowed', { 'Which colour?': 'Red' }]])
    // A second answer to the same request is passed over.
    sessions.answer(id, first.requestId, { allow: false, message: '' })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    await sessions.send(id, { text: 'ask Bash {"command":"ls"}' })
    const second = await openAsk(sessions, id)
    sessions.answer(id, second.requestId, { allow: false, message: '' })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(2))
    expect(ended.slice(1)).toEqual([[id, second.requestId, 'denied']])
  })

  it('tells of an ask the CLI gave up as cancelled, and of each left when the agent leaves', async () => {
    const { ended, hooks } = hearing()
    const sessions = manager({ hooks })
    const id = await started(sessions)
    await sessions.send(id, { text: `ask AskUserQuestion ${JSON.stringify(QUESTIONS)}` })
    const first = await openAsk(sessions, id)
    await sessions.interrupt(id)
    await until(() => expect(ended).toEqual([[id, first.requestId, 'cancelled']]))
    await until(() => expect(sessions.current(project.id)?.status).toBe('idle'))
    await sessions.send(id, { text: `ask AskUserQuestion ${JSON.stringify(QUESTIONS)}` })
    const second = await openAsk(sessions, id)
    // Gone with no word of the request.
    process.kill(pids[0], 'SIGKILL')
    await until(() => expect(ended).toEqual([[id, first.requestId, 'cancelled'], [id, second.requestId, 'cancelled']]))
  })

  it('answers that are held for a request go to the CLI over what the card says', async () => {
    const { ended, hooks } = hearing({ 'Which colour?': 'Blue', 'Not asked?': 'x' })
    const sessions = manager({ hooks })
    const id = await started(sessions)
    await sessions.send(id, { text: `ask AskUserQuestion ${JSON.stringify(QUESTIONS)}` })
    const ask = await openAsk(sessions, id)
    sessions.answer(id, ask.requestId, { allow: true, updatedInput: { answers: { 'Which colour?': 'Red', 'Which size?': 'L' } } })
    const answers = { 'Which colour?': 'Blue', 'Which size?': 'L' }
    expect(ended).toEqual([[id, ask.requestId, 'allowed', answers]])
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    expect(of(sessions, id, 'tool')[0].result).toBe(`allowed: ${JSON.stringify({ ...QUESTIONS, answers })}`)
  })

  it('a hook that throws costs the ask nothing', async () => {
    const lines: string[] = []
    const fail = (): never => {
      throw new Error('boom')
    }
    const sessions = manager({ hooks: { onAsk: fail, onAskEnded: fail, heldAnswers: fail } })
    const log = vi.spyOn(console, 'error').mockImplementation((e) => void lines.push(String(e)))
    const id = await started(sessions)
    await sessions.send(id, { text: `ask AskUserQuestion ${JSON.stringify(QUESTIONS)}` })
    const ask = await openAsk(sessions, id)
    expect(sessions.current(project.id)?.status).toBe('needs_input')
    sessions.answer(id, ask.requestId, { allow: true, updatedInput: { answers: { 'Which size?': 'S' } } })
    await until(() => expect(of(sessions, id, 'turn')).toHaveLength(1))
    expect(of(sessions, id, 'tool')[0].result).toContain('"Which size?":"S"')
    expect(lines).toHaveLength(3)
    log.mockRestore()
  })

  it('refuses a Write outside the project folder, and nothing is written there', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, 'write ../outside.txt x')
    expect(existsSync(join(project.dir, '..', 'outside.txt'))).toBe(false)
    const [tool] = of(sessions, id, 'tool')
    expect(tool.state).toBe('error')
    expect(tool.result).toContain(`works on the project in ${project.dir}`)
    await turn(sessions, id, 'write .molda/session.json x')
    expect(of(sessions, id, 'tool')[1].result).toContain('may not write under .molda/')
    await turn(sessions, id, 'write main.txt x')
    expect(readFileSync(join(project.dir, 'main.txt'), 'utf8')).toBe('x')
  })

  it('asks before the first chat in a folder with Claude Code settings of its own', async () => {
    mkdirSync(join(project.dir, '.claude'))
    writeFileSync(join(project.dir, '.claude', 'settings.json'), '{}')
    const sessions = manager()
    expect(await sessions.start(project)).toEqual({ refused: 'This folder has Claude Code settings of its own', question: { kind: 'trust', files: ['.claude/settings.json'] } })
    expect([pids, tokens, existsSync(configDir), existsSync(join(project.dir, '.molda'))]).toEqual([[], [], false, false])
    expect(sessions.current(project.id)).toBeNull()
    await trust.accept(project.dir)
    await started(sessions)
    expect(pids).toHaveLength(1)
  })

  it('on linux says that Claude Code was not found in the words it had', () => {
    expect(notFoundWords('linux')).toBe('Claude Code was not found on PATH. Install it, or start MOLDA from a terminal where claude runs.')
  })

  it('on darwin names the folders that were looked in too', () => {
    expect(notFoundWords('darwin')).toBe(
      'Claude Code was not found on PATH. Install it, or start MOLDA from a terminal where claude runs. ' +
        "Looked on your login shell's PATH and in ~/.local/bin, /usr/local/bin, /opt/homebrew/bin and ~/.claude/local."
    )
  })

  it('says in plain words that Claude Code was not found, and starts nothing', async () => {
    for (const sessions of [manager({ agent: '/nonexistent/claude' }), manager({ agent: 'claude', env: { PATH: join(root, 'empty') } })]) {
      expect(await sessions.start(project)).toEqual({ refused: NOT_FOUND })
      expect(sessions.current(project.id)).toBeNull()
    }
    expect([pids, tokens, existsSync(configDir)]).toEqual([[], [], false])
  })

  it('stop ends the agent mid-turn, revokes its token and writes nothing after', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await sessions.send(id, { text: 'slow 30' })
    await until(() => expect(of(sessions, id, 'text')).toHaveLength(1))
    expect(await mcpStatus(tokens[0])).toBe(200)
    await sessions.stop(id)
    await until(() => expect(alive(pids[0])).toBe(false), 5000)
    expect(await mcpStatus(tokens[0])).toBe(404)
    expect(sessions.current(project.id)).toBeNull()
    expect(items(sessions, id).at(-1)).toMatchObject({ kind: 'note', text: 'The session ended' })
    const after = tree(project.dir)
    await new Promise((done) => setTimeout(done, 1000))
    expect(tree(project.dir)).toEqual(after)
    await expect(sessions.send(id, { text: 'say more' })).rejects.toThrow('This session has ended')
  })

  it('ends what the agent started along with it, even an agent that will not leave', async () => {
    // A folder with no space in its name: MOLDA_AGENT_CMD, a developer's switch, is split on spaces (`claude.ts`).
    const bin = realpathSync(mkdtempSync(join(tmpdir(), 'molda-wrapper-')))
    onTestFinished(() => rmSync(bin, { recursive: true, force: true }))
    const wrapper = join(bin, 'wrapper.sh')
    const child = join(root, 'child.pid')
    // A process of the agent's group that ignores the hangup, as a tool the agent runs might.
    writeFileSync(wrapper, `#!/bin/sh\nsh -c 'trap "" HUP TERM; exec sleep 60' >/dev/null 2>&1 &\necho $! > '${child}'\nexec node '${FAKE}' "$@"\n`)
    chmodSync(wrapper, 0o755)
    const environments: Record<string, string>[] = [{}, { FAKE_AGENT_STUBBORN: '1' }]
    for (const env of environments) {
      const sessions = manager({ agent: wrapper, env })
      const id = await started(sessions)
      await turn(sessions, id, 'say hello')
      const grandchild = Number(readFileSync(child, 'utf8'))
      strays.push(grandchild)
      expect(alive(grandchild)).toBe(true)
      await sessions.stop(id)
      await until(() => expect([alive(pids.at(-1)!), alive(grandchild)]).toEqual([false, false]), 6000)
    }
  }, 20_000)

  it('ends a session that is still starting when everything is stopped', async () => {
    const sessions = manager()
    expect(sessions.busy).toBe(false)
    const starting = sessions.start(project)
    expect(sessions.busy).toBe(true)
    await sessions.stopAll()
    await starting
    expect(sessions.busy).toBe(false)
    expect(sessions.current(project.id)).toBeNull()
    for (const pid of pids) await until(() => expect(alive(pid)).toBe(false), 5000)
    expect(tokens.length).toBe(pids.length)
    for (const token of tokens) expect(await mcpStatus(token)).toBe(404)
  })

  it('writes only under .molda: the chat log, the session file and .molda/.gitignore', async () => {
    writeFileSync(join(project.dir, 'notes.md'), 'a note')
    const before = tree(project.dir)
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    await sessions.stop(id)
    const after = tree(project.dir)
    const added = [...after.keys()].filter((path) => !before.has(path))
    expect(added.filter((path) => path !== '.molda' && !path.startsWith('.molda/'))).toEqual([])
    expect(added.sort()).toEqual(expect.arrayContaining(['.molda/.gitignore', '.molda/chat', '.molda/session.json']))
    expect(after.get('notes.md')).toBe(before.get('notes.md'))
    expect(readFileSync(join(project.dir, '.molda', '.gitignore'), 'utf8').split('\n').filter(Boolean).sort()).toEqual(['chat/', 'session.json'])
  })

  it('writes nothing through a .molda that is a link, says so once, and the chat still runs', async () => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(project.dir, '.molda'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const told: string[] = []
    onNotOwn((_dir, message) => told.push(message))
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    await turn(sessions, id, 'say again')
    await sessions.stop(id)
    expect(of(sessions, id, 'text').map((t) => t.text)).toEqual(['hello', 'again'])
    expect(readdirSync(outside)).toEqual([])
    expect(told).toEqual([expect.stringContaining('is a link')])
  })

  it('never keeps the token in the log or the transcript, though the agent says it', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, `say my token is ${tokens[0]}`)
    await sessions.stop(id)
    expect(JSON.stringify(items(sessions, id))).not.toContain(tokens[0])
    const [log] = readdirSync(join(project.dir, '.molda', 'chat'))
    expect(readFileSync(join(project.dir, '.molda', 'chat', log), 'utf8')).not.toContain(tokens[0])
  })

  it('resumes the stored conversation with --resume', async () => {
    const sessions = manager()
    expect(sessions.resumable(project)).toBe(false)
    const first = await started(sessions)
    await turn(sessions, first, 'say remember me')
    await sessions.stop(first)
    expect(sessions.resumable(project)).toBe(true)
    const conversation = (JSON.parse(readFileSync(join(project.dir, '.molda', 'session.json'), 'utf8')) as { conversationId: string }).conversationId
    const second = await started(sessions, { resume: true })
    await turn(sessions, second, 'argv')
    expect(of(sessions, second, 'text')[0].text).toContain(`"--resume","${conversation}"`)
    // The log as it was, with nothing added to it: what the first session said, and that it ended.
    expect(sessions.history(second)!.earlier.map((i) => i.kind)).toEqual(['user', 'text', 'turn', 'note'])
    // Only the newest session of a project keeps its transcript.
    expect(sessions.history(first)).toBeUndefined()
  })

  it('stops a turn when asked, and takes the next prompt', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await sessions.send(id, { text: 'slow 20' })
    await until(() => expect(of(sessions, id, 'text')).toHaveLength(1))
    await sessions.interrupt(id)
    await until(() => expect(of(sessions, id, 'turn')).toMatchObject([{ stopped: true }]))
    await turn(sessions, id, 'say on we go')
    expect(of(sessions, id, 'text').at(-1)!.text).toBe('on we go')
  })

  it('starts a new session and a resumed one on the model and effort last chosen, and none when none was', async () => {
    const argvOf = async (sessions: Sessions, id: string): Promise<string[]> => {
      await turn(sessions, id, 'argv')
      return JSON.parse(of(sessions, id, 'text').at(-1)!.text) as string[]
    }
    const plain = manager()
    const none = await argvOf(plain, await started(plain))
    expect(none.some((a) => a.startsWith('--model') || a.startsWith('--effort'))).toBe(false)
    await plain.stopAll()

    const sessions = manager({ kept: () => ({ model: 'haiku', effort: 'high' }) })
    const first = await argvOf(sessions, await started(sessions))
    expect(first).toContain('--model=haiku')
    expect(first).toContain('--effort=high')
    await sessions.stop(sessions.current(project.id)!.sessionId)
    const again = manager({ kept: () => ({ model: 'haiku', effort: 'high' }) })
    const resumed = await argvOf(again, await started(again, { resume: true }))
    expect(resumed).toContain('--model=haiku')
    expect(resumed).toContain('--effort=high')
  })

  it('passes over a kept model the list no longer has, with a quiet note and no error', async () => {
    const sessions = manager({ kept: () => ({ model: 'gone-model', effort: 'low' }) })
    const id = await started(sessions)
    await turn(sessions, id, 'argv')
    const argv = JSON.parse(of(sessions, id, 'text').at(-1)!.text) as string[]
    expect(argv.some((a) => a.startsWith('--model'))).toBe(false)
    expect(argv).toContain('--effort=low')
    expect(of(sessions, id, 'note').filter((n) => n.text.includes('gone-model')).map((n) => n.tone)).toEqual(['quiet'])
  })

  it('takes a model, an effort and a mode for the session, and refuses what is none', async () => {
    const sessions = manager()
    const id = await started(sessions)
    await sessions.setModel(id, 'haiku')
    await sessions.setEffort(id, 'high')
    await sessions.setMode(id, 'plan')
    expect(sessions.history(id)!.meta).toMatchObject({ effort: 'high', permissionMode: 'plan' })
    await turn(sessions, id, 'say hello')
    expect(sessions.history(id)!.meta.model).toBe('haiku')
    await expect(sessions.setModel(id, '--bare')).rejects.toThrow('not a model')
    await expect(sessions.setEffort(id, 'most' as never)).rejects.toThrow('not an effort')
    await expect(sessions.setMode(id, 'bypassPermissions' as never)).rejects.toThrow('not a mode')
  })

  it('answers 404 to a hook without the token, and its own MCP client works while it runs', async () => {
    const sessions = manager()
    const id = await started(sessions)
    const hook = await fetch(http.url(`/hooks/${id}/Stop`), { method: 'POST', body: '{}' })
    expect(hook.status).toBe(404)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(http.url(`/mcp/${project.id}`)), { requestInit: { headers: { [SESSION_HEADER]: tokens[0] } } }))
    expect((await client.listTools()).tools.map((t) => t.name)).toContain('project')
    await client.close()
  })

  // An agent that left by itself has gone before what it said is on the disk: whoever ends everything (a quit, and a
  // spec that removes the project's folder) must still wait for that.
  it.each([
    ['left by itself', async (_sessions: Sessions) => process.kill(pids[0], 'SIGKILL')],
    ['was killed at a quit', async (sessions: Sessions) => sessions.killAll()]
  ])('is busy, and neither stop nor stopAll is done, until the log of an agent that %s is written', async (_how, end) => {
    const sessions = manager()
    const id = await started(sessions)
    await turn(sessions, id, 'say hello')
    let write!: () => void
    disk.held = new Promise<void>((resolve) => (write = resolve))
    const done: string[] = []
    try {
      await end(sessions)
      await until(() => expect(sessions.current(project.id)).toBeNull())
      expect(sessions.busy).toBe(true)
      const waits = [sessions.stop(id).then(() => done.push('stop')), sessions.stopAll().then(() => done.push('stopAll'))]
      await new Promise((r) => setTimeout(r, 100))
      expect(done).toEqual([])
      write()
      await Promise.all(waits)
    } finally {
      write()
      disk.held = null
    }
    expect(sessions.busy).toBe(false)
    const [log] = readdirSync(join(project.dir, '.molda', 'chat'))
    expect(readFileSync(join(project.dir, '.molda', 'chat', log), 'utf8')).toContain('The session ended')
  })

  it('says what the CLI wrote when it leaves by itself, and that it did not start', async () => {
    const sessions = manager({ env: { FAKE_AGENT_FAIL: 'error: unknown option --effort' } })
    const id = await started(sessions)
    await until(() => expect(sessions.current(project.id)).toBeNull())
    await until(() => expect(of(sessions, id, 'note').map((n) => n.text)).toContain('The session ended'))
    const notes = of(sessions, id, 'note').map((n) => n.text)
    expect(notes).toContain('Claude Code stopped (exit code 1): error: unknown option --effort')
    expect(notes).toContain('It did not start: is `claude` up to date and signed in? Run `claude` in a terminal to see why.')
  })
})
