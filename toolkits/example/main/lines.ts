// A protocol over a raw engine's pipes, which are the toolkit's to speak over. This one is a JSON object to a line:
// `{ id, op }` goes in, and `{ id, ... }` or `{ id, error }` comes out. `../engine/echo.mjs` is the other side.

import { createInterface } from 'node:readline'
import type { Engine } from '@molda/sdk'

const TIMEOUT_MS = 30_000
/** `exited` may settle before the last lines have been read: they get this long. */
const LAST_WORDS_MS = 500

type Reply = { id?: number; error?: string } | null

export function lineEngine(engine: Engine): { request<T>(op: string): Promise<T>; dispose(): Promise<void> } {
  const waiting = new Map<number, (reply: Reply | Error) => void>()
  let ids = 0
  let gone: Error | undefined
  createInterface({ input: engine.stdout }).on('line', (line) => {
    let reply: Reply = null
    try {
      reply = JSON.parse(line) as Reply
    } catch {
      // Not an answer.
    }
    waiting.get(reply?.id ?? 0)?.(reply?.error ? new Error(reply.error) : reply)
  })
  void engine.exited.then(({ code, signal }) =>
    setTimeout(() => {
      gone = new Error(`the engine stopped: ${engine.stderrTail().split('\n').at(-1) || (signal ?? `it exited with ${code}`)}`)
      for (const answer of waiting.values()) answer(gone)
    }, LAST_WORDS_MS)
  )
  return {
    request: <T>(op: string) =>
      new Promise<T>((done, fail) => {
        if (gone) return fail(gone)
        const id = ++ids
        const end = (reply: Reply | Error): void => {
          clearTimeout(timer)
          waiting.delete(id)
          if (reply instanceof Error) fail(reply)
          else done(reply as T)
        }
        const timer = setTimeout(() => end(new Error(`the engine did not answer ${op} in ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS)
        waiting.set(id, end)
        engine.stdin.write(`${JSON.stringify({ id, op })}\n`)
      }),
    dispose: () => engine.dispose()
  }
}
