import { describe, expect, it } from 'vitest'
import { fitEdge, MOST_SENT_EDGE, pictureTypeOf } from './chatPicture'

describe('what the first bytes say', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])
  const webp = Uint8Array.from([...Buffer.from('RIFF'), 1, 0, 0, 0, ...Buffer.from('WEBPVP8 ')])

  it('a png, a jpeg and a webp are known', () => {
    expect(pictureTypeOf(png)).toBe('image/png')
    expect(pictureTypeOf(jpeg)).toBe('image/jpeg')
    expect(pictureTypeOf(webp)).toBe('image/webp')
  })

  it.each([
    ['text', Uint8Array.from(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))],
    ['a gif', Uint8Array.from(Buffer.from('GIF89a......'))],
    ['a riff that is no webp', Uint8Array.from([...Buffer.from('RIFF'), 1, 0, 0, 0, ...Buffer.from('WAVEfmt ')])],
    ['too few bytes', Uint8Array.from([0x89, 0x50])],
    ['nothing', new Uint8Array()]
  ])('%s is none of them', (_what, bytes) => {
    expect(pictureTypeOf(bytes)).toBeNull()
  })
})

describe('the size a picture is sent at', () => {
  it('keeps one that is small enough', () => {
    expect(fitEdge(2000, 1000)).toEqual({ width: 2000, height: 1000 })
    expect(fitEdge(10, 10)).toEqual({ width: 10, height: 10 })
  })

  it('brings the long edge to the most and keeps the shape', () => {
    expect(fitEdge(4000, 2000)).toEqual({ width: MOST_SENT_EDGE, height: 1000 })
    expect(fitEdge(1500, 6000)).toEqual({ width: 500, height: MOST_SENT_EDGE })
  })

  it('never makes a side nothing', () => {
    expect(fitEdge(100000, 1)).toEqual({ width: MOST_SENT_EDGE, height: 1 })
  })
})
