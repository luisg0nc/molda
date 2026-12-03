// Under test MOLDA runs a stand-in or nothing. No case here starts a process: `chat`, which would, is replaced, and
// the only `claude` on the PATH given is an empty file of the test's own.
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startHttp } from '../http'
import { Trust } from '../trust'
import { agentReplaced, mainAdapter } from './claude'
import { NO_DOMAIN } from './domain'
import { Sessions } from './manager'
import { KnownModels } from './models'

const REFUSED = 'MOLDA is under test (MOLDA_TEST=1) with no MOLDA_AGENT_CMD: it starts no session, so that no test reaches the real claude. Name a stand-in in MOLDA_AGENT_CMD.'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'molda-standin-'))
  writeFileSync(join(root, 'claude'), '#!/bin/sh\n')
  chmodSync(join(root, 'claude'), 0o755)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A session asked for as main asks for one, in this environment: what it was answered, and whether the agent was to be started. */
async function start(switches: Record<string, string>) {
  const env = { PATH: root, ...switches }
  const adapter = mainAdapter(env)
  const chat = vi.fn(() => {
    throw new Error('an agent would have been started')
  })
  adapter.chat = chat
  const http = await startHttp()
  const configDir = join(root, 'agent')
  const sessions = new Sessions({ http, adapter: () => adapter, configDir, env, domain: NO_DOMAIN, trust: new Trust(null, root), models: new KnownModels(null), systemPrompt: () => '' })
  try {
    const answer = await sessions.start({ id: 'p0123456789ab', dir: root, name: 'lamp' }).catch((e: Error) => e.message)
    return { answer, started: chat.mock.calls.length, wrote: existsSync(configDir) }
  } finally {
    await http.close()
  }
}

describe('under test', () => {
  it.each([[{}], [{ MOLDA_AGENT_CMD: '' }], [{ MOLDA_AGENT_CMD: '  ' }]] as Array<[Record<string, string>]>)('with no stand-in named (%j) no session is started, and why is said', async (more) => {
    expect(await start({ MOLDA_TEST: '1', ...more })).toEqual({ answer: { refused: REFUSED }, started: 0, wrote: false })
  })

  it('with a stand-in named, it is the one started', async () => {
    expect(mainAdapter({ MOLDA_TEST: '1', MOLDA_AGENT_CMD: 'node stand-in.mjs' }).probe).toEqual({ command: 'node', args: ['stand-in.mjs'] })
    expect((await start({ MOLDA_TEST: '1', MOLDA_AGENT_CMD: join(root, 'claude') })).started).toBe(1)
  })
})

it('out of test, claude is what is started when nothing else is named', async () => {
  expect(mainAdapter({}).probe).toEqual({ command: 'claude', args: [] })
  expect((await start({})).started).toBe(1)
})

describe('whether the command of the agent is replaced', () => {
  it.each([
    [{}, false],
    [{ MOLDA_AGENT_CMD: '' }, false],
    [{ MOLDA_AGENT_CMD: '  ' }, false],
    [{ MOLDA_AGENT_CMD: 'node stand-in.mjs' }, true]
  ] as Array<[Record<string, string>, boolean]>)('in %j: %j', (env, replaced) => {
    expect(agentReplaced(env)).toBe(replaced)
  })
})
