// A project folder that is deleted or moved while MOLDA is at work in it stays gone: no write brings it back.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem } from '../shared/chat'

/** What happens to the project just before one of the two is reached, as if the person did it at that moment. */
const meanwhile = vi.hoisted(() => ({ beforeWrite: null as null | (() => void), beforeIgnore: null as null | (() => void) }))
vi.mock('./atomic', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./atomic')>()
  return {
    writeFileAtomic: (...args: Parameters<typeof actual.writeFileAtomic>) => {
      meanwhile.beforeWrite?.()
      return actual.writeFileAtomic(...args)
    }
  }
})
vi.mock('./ignored', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ignored')>()
  return {
    ensureIgnored: async (...args: Parameters<typeof actual.ensureIgnored>) => {
      await actual.ensureIgnored(...args)
      meanwhile.beforeIgnore?.()
    }
  }
})

import { writeOwn } from './own'
import { appendItems, trimLog } from './sessions/chatlog'
import { storeConversation } from './sessions/resume'

const CONVERSATION = '6c9664ef-90c4-4c7f-b6d5-180948ac85ee'
const note: ChatItem = { kind: 'note', id: 'n1', text: 'a note', tone: 'quiet' }
let root: string
let project: string
const remove = (): void => rmSync(project, { recursive: true, force: true })

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-gone-')))
  project = join(root, 'lid')
  mkdirSync(project)
})
afterEach(() => {
  meanwhile.beforeWrite = null
  meanwhile.beforeIgnore = null
  rmSync(root, { recursive: true, force: true })
})

describe('a project folder that is gone', () => {
  it('is not brought back by writeOwn', async () => {
    remove()
    await expect(writeOwn(project, 'session.json', 'x')).rejects.toThrow('ENOENT')
    expect(existsSync(project)).toBe(false)
  })

  it('is not brought back by a conversation put on file', async () => {
    remove()
    await expect(storeConversation(project, CONVERSATION)).rejects.toThrow('ENOENT')
    expect(existsSync(project)).toBe(false)
  })

  it('is not brought back when it goes between the folder check and the write', async () => {
    meanwhile.beforeWrite = remove
    await expect(writeOwn(project, 'session.json', 'x')).rejects.toThrow('ENOENT')
    expect(existsSync(project)).toBe(false)
  })

  it('is not brought back by the chat log, when it goes while the log is being written', async () => {
    meanwhile.beforeIgnore = remove
    await expect(appendItems(project, CONVERSATION, [note])).rejects.toThrow('ENOENT')
    expect(existsSync(project)).toBe(false)
  })

  it('is not brought back by the cut of a long log', async () => {
    await appendItems(project, CONVERSATION, [note, note, note])
    meanwhile.beforeWrite = remove
    expect(await trimLog(project, CONVERSATION, 1, 1)).toBe(false)
    expect(existsSync(project)).toBe(false)
  })
})
