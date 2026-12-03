// @vitest-environment node
// A refusal is the reader's own, whatever `pipeline` rejects with. On some versions of Node, a throw from the function
// that reads the unzipped bytes comes back as the abort of the other streams, so here every failure does.

import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as Streams from 'node:stream/promises'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { unpack } from './archive'

vi.mock('node:stream/promises', async (real) => {
  const streams = await real<typeof Streams>()
  const pipeline = (...args: unknown[]): Promise<void> =>
    (streams.pipeline as (...all: unknown[]) => Promise<void>)(...args).catch(() => {
      throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' })
    })
  return { ...streams, pipeline, default: { ...streams, pipeline } }
})

let root: string
let into: string
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda unpack-')))
  into = join(root, 'into')
  await mkdir(into)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const refusal = async (bytes: Buffer): Promise<string> => {
  const file = join(root, 'kit.tgz')
  await writeFile(file, bytes)
  return unpack(file, into).then(
    () => 'it was unpacked',
    (e: Error) => e.message
  )
}

test.each([
  ['a header that is no header', gzipSync('x'.repeat(2048)), /bad checksum/],
  ['zeros without end', gzipSync(Buffer.alloc(2 * 1024 * 1024)), /after its end/],
  ['what is not gzip', Buffer.from('<!doctype html>'), /^This is not a gzip archive\.$/],
  ['nothing at all', Buffer.alloc(0), /^The archive ends early: it is not whole\.$/],
  ['gzip cut short', gzipSync('x'.repeat(100)).subarray(0, 12), /^The archive ends early: it is not whole\.$/]
])('%s is refused in the reader’s words', async (_what, bytes, words) => {
  expect(await refusal(bytes)).toMatch(words)
})

test('gzip with its last bytes wrong is refused in fixed words, none of zlib’s', async () => {
  const whole = gzipSync(Buffer.alloc(1024))
  whole.writeUInt32LE(1, whole.length - 8)
  expect(await refusal(whole)).toBe('The archive is not a whole gzip file.')
})
