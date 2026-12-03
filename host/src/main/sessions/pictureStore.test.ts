import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pictureFile } from '../../shared/chatPicture'
import { keepPicture, MOST_CHAT_PICTURE_BYTES, MOST_PICTURE_BYTES, readPicture } from './pictureStore'

/** The head of a PNG of this size, and `extra` bytes more, each `fill`: enough for what the store reads. */
function png(width: number, height: number, extra = 0, fill = 0): Buffer {
  const head = Buffer.alloc(24)
  head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  head.writeUInt32BE(13, 8)
  head.write('IHDR', 12, 'ascii')
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return Buffer.concat([head, Buffer.alloc(extra, fill)])
}

/** A JPEG: its start, one APP0 segment, and the frame header that says its size. */
const jpeg = (width: number, height: number): Buffer =>
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9])

/** A WebP of the extended kind, whose canvas is said less one. */
function webp(width: number, height: number): Buffer {
  const all = Buffer.alloc(30)
  all.write('RIFF', 0, 'ascii')
  all.writeUInt32LE(22, 4)
  all.write('WEBPVP8X', 8, 'ascii')
  all.writeUInt32LE(10, 16)
  all.writeUIntLE(width - 1, 24, 3)
  all.writeUIntLE(height - 1, 27, 3)
  return all
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'molda-pictures-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const folder = (): string => join(dir, '.molda', 'chat', 'pictures')

describe('what is kept', () => {
  it.each([
    ['png', 'image/png', png(40, 30)],
    ['jpg', 'image/jpeg', jpeg(320, 200)],
    ['webp', 'image/webp', webp(64, 48)]
  ])('a %s, told by its first bytes, in a file named by its hash', async (ext, mediaType, bytes) => {
    const kept = await keepPicture(dir, bytes)
    expect(kept).toMatchObject({ mediaType, bytes: bytes.length })
    expect(kept!.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(pictureFile(kept!)).toBe(`chat/pictures/${kept!.hash}.${ext}`)
    expect(readFileSync(join(dir, '.molda', pictureFile(kept!)!))).toEqual(bytes)
    expect(kept).not.toHaveProperty('path')
  })

  it.each([
    ['a png', png(40, 30), 40, 30],
    ['a jpeg', jpeg(320, 200), 320, 200],
    ['a webp', webp(64, 48), 64, 48]
  ])('says the size of %s', async (_name, bytes, width, height) => {
    expect(await keepPicture(dir, bytes)).toMatchObject({ width, height })
  })

  it.each([
    ['a gif', Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1')],
    ['an svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['a RIFF that is no webp', Buffer.from('RIFF\x04\x00\x00\x00WAVE', 'latin1')],
    ['nothing', Buffer.alloc(0)]
  ])('keeps no %s, and makes no folder for it', async (_name, bytes) => {
    expect(await keepPicture(dir, bytes)).toBeNull()
    expect(existsSync(join(dir, '.molda'))).toBe(false)
  })

  it('keeps a picture of 8 MiB, and none over it', async () => {
    expect(MOST_PICTURE_BYTES).toBe(8 * 1024 * 1024)
    expect(await keepPicture(dir, png(1, 1, MOST_PICTURE_BYTES - 24))).not.toBeNull()
    expect(await keepPicture(dir, png(1, 1, MOST_PICTURE_BYTES - 23))).toBeNull()
    expect(readdirSync(folder())).toHaveLength(1)
  })

  it('keeps one hash once, however often and however close together it comes', async () => {
    const [a, b] = await Promise.all([keepPicture(dir, png(2, 2)), keepPicture(dir, png(2, 2))])
    const inode = statSync(join(folder(), `${a!.hash}.png`)).ino
    expect(await keepPicture(dir, png(2, 2))).toEqual(a)
    expect(b).toEqual(a)
    expect(readdirSync(folder())).toEqual([`${a!.hash}.png`])
    expect(statSync(join(folder(), `${a!.hash}.png`)).ino).toBe(inode)
  })

  it('has git pass over the chat’s folder', async () => {
    await keepPicture(dir, png(2, 2))
    expect(readFileSync(join(dir, '.molda', '.gitignore'), 'utf8').split('\n')).toContain('chat/')
  })
})

describe('own.ts’s rule', () => {
  it.each(['.molda', '.molda/chat', '.molda/chat/pictures'])('writes nothing through a link at %s', async (at) => {
    const outside = mkdtempSync(join(tmpdir(), 'molda-outside-'))
    const path = join(dir, at)
    mkdirSync(join(path, '..'), { recursive: true })
    symlinkSync(outside, path)
    expect(await keepPicture(dir, png(2, 2))).toBeNull()
    expect(readdirSync(outside)).toEqual([])
    rmSync(outside, { recursive: true, force: true })
  })

  it('brings back no project folder that is gone', async () => {
    rmSync(dir, { recursive: true })
    expect(await keepPicture(dir, png(2, 2))).toBeNull()
    expect(existsSync(dir)).toBe(false)
  })
})

describe('the most the chat holds', () => {
  const age = (hash: string, seconds: number): void => utimesSync(join(folder(), `${hash}.png`), seconds, seconds)

  it('is 200 MiB', () => expect(MOST_CHAT_PICTURE_BYTES).toBe(200 * 1024 * 1024))

  it('loses the oldest first, after each write, and never the one just kept', async () => {
    const most = 3 * 124
    const one = (n: number) => keepPicture(dir, png(n, n, 100, n), { most })
    const a = (await one(1))!
    age(a.hash, 1000)
    const b = (await one(2))!
    age(b.hash, 2000)
    const c = (await one(3))!
    age(c.hash, 3000)
    const d = (await one(4))!
    expect(readdirSync(folder()).sort()).toEqual([b, c, d].map((kept) => `${kept.hash}.png`).sort())
    // One that comes again is the newest again.
    await one(2)
    const e = (await one(5))!
    expect(readdirSync(folder()).sort()).toEqual([b, d, e].map((kept) => `${kept.hash}.png`).sort())
    const alone = (await keepPicture(dir, png(9, 9, 1000), { most }))!
    expect(readdirSync(folder())).toEqual([`${alone.hash}.png`])
  })

  it('counts and removes only files named as its own', async () => {
    mkdirSync(folder(), { recursive: true })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(folder(), 'mine.png'), Buffer.alloc(1000))
    utimesSync(join(folder(), 'mine.png'), 1, 1)
    await keepPicture(dir, png(2, 2), { most: 30 })
    expect(existsSync(join(folder(), 'mine.png'))).toBe(true)
  })
})

describe('reading one back', () => {
  it('answers the bytes of a record, and nothing for one that is gone or names no file', async () => {
    const kept = (await keepPicture(dir, png(2, 2)))!
    expect(await readPicture(dir, kept)).toEqual(png(2, 2))
    expect(await readPicture(dir, { hash: '0'.repeat(64), mediaType: 'image/png' })).toBeNull()
    expect(await readPicture(dir, { hash: '../../x', mediaType: 'image/png' })).toBeNull()
  })

  it.each([
    [{ hash: 'a'.repeat(64), mediaType: 'image/gif' }],
    [{ hash: 'A'.repeat(64), mediaType: 'image/png' }],
    [{ hash: `${'a'.repeat(63)}/`, mediaType: 'image/png' }],
    [{ mediaType: 'image/png' }]
  ])('has no file for %j', (record) => {
    expect(pictureFile(record)).toBeNull()
  })
})
