import { describe, expect, it } from 'vitest'
import { MOST_SENT_BYTES, MOST_SENT_EDGE } from '../../../shared/chatPicture'
import { type Decoder, takePictures } from './pictureIntake'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff, 0xe0]
const file = (name: string, head: number[], size = 64): File => new File([Uint8Array.from([...head, ...new Array(Math.max(0, size - head.length)).fill(1)])], name)

/** A decoder that says one size, and makes what it is asked for of that size and `weight` bytes (halved by each step down in size, as a smaller picture is). */
function decoder(size: { width: number; height: number } | null, weight = (w: number, h: number): number => w * h): Decoder & { scaled: Array<[number, number, string]> } {
  const scaled: Array<[number, number, string]> = []
  return {
    scaled,
    size: async () => size,
    scale: async (_file, width, height, type) => {
      scaled.push([width, height, type])
      return new Blob([Uint8Array.from([...(type === 'image/jpeg' ? JPEG : PNG), ...new Array(weight(width, height)).fill(2)])], { type })
    }
  }
}

describe('taking pictures in', () => {
  it('takes a small png as it is, with its bytes in base64', async () => {
    const one = file('a.png', PNG)
    const { taken, refused } = await takePictures([one], 0, decoder({ width: 30, height: 20 }))
    expect(refused).toEqual([])
    expect(taken).toMatchObject([{ mediaType: 'image/png', width: 30, height: 20, smaller: false, name: 'a.png' }])
    expect(Buffer.from(taken[0].data, 'base64')).toEqual(Buffer.from(await one.arrayBuffer()))
  })

  it('tells a picture by its first bytes, whatever the file is called', async () => {
    const { taken } = await takePictures([file('photo.png', JPEG)], 0, decoder({ width: 3, height: 3 }))
    expect(taken[0].mediaType).toBe('image/jpeg')
  })

  it('refuses in words what is no png, jpeg or webp, and what is too big, and sends none of it as text', async () => {
    const svg = new File(['<svg/>'], 'logo.svg')
    const huge = file('huge.png', PNG, 8 * 1024 * 1024 + 1)
    const { taken, refused } = await takePictures([svg, huge], 0, decoder({ width: 3, height: 3 }))
    expect(taken).toEqual([])
    expect(refused).toEqual(['logo.svg is not a PNG, JPEG or WebP picture, so it is not sent.', 'huge.png is over 8 MiB, so it is not sent.'])
  })

  it('refuses one it cannot read as a picture', async () => {
    const { taken, refused } = await takePictures([file('broken.png', PNG)], 0, decoder(null))
    expect(taken).toEqual([])
    expect(refused).toEqual(['broken.png could not be read as a picture, so it is not sent.'])
  })

  it('takes 8 to a message and refuses the ninth in words, counting those already held', async () => {
    const nine = Array.from({ length: 9 }, (_, i) => file(`${i}.png`, PNG))
    const first = await takePictures(nine, 0, decoder({ width: 3, height: 3 }))
    expect(first.taken).toHaveLength(8)
    expect(first.refused).toEqual(['At most 8 pictures go with a message.'])
    const more = await takePictures([file('x.png', PNG), file('y.png', PNG)], 7, decoder({ width: 3, height: 3 }))
    expect(more.taken.map((t) => t.name)).toEqual(['x.png'])
    expect(more.refused).toEqual(['At most 8 pictures go with a message.'])
  })

  it('makes a picture smaller when its long edge is over the most, and says it is smaller', async () => {
    const wide = decoder({ width: 5000, height: 2500 }, () => 100)
    const { taken, refused } = await takePictures([file('wide.png', PNG)], 0, wide)
    expect(refused).toEqual([])
    expect(wide.scaled[0]).toEqual([MOST_SENT_EDGE, 1000, 'image/png'])
    expect(taken[0]).toMatchObject({ width: MOST_SENT_EDGE, height: 1000, smaller: true, mediaType: 'image/png' })
  })

  it('makes a picture smaller when it is over the bytes, by steps, and keeps what came of the first step that fits', async () => {
    // 4 bytes for each pixel of a 2000 x 1000 picture is far over; a step of 3/4 each way takes half off, and so on.
    const heavy = decoder({ width: 2000, height: 1000 }, (w, h) => w * h * 4)
    const { taken } = await takePictures([file('heavy.png', PNG, 5 * 1024 * 1024)], 0, heavy)
    expect(taken[0].smaller).toBe(true)
    expect(Buffer.from(taken[0].data, 'base64').length).toBeLessThanOrEqual(MOST_SENT_BYTES)
    expect(heavy.scaled.length).toBeGreaterThan(1)
  })

  it('tries a jpeg for a png that stays too big, and keeps it when that fits', async () => {
    // A png weighs 4 bytes a pixel and a jpeg 1 here: 2000 x 1500 is 12 MB as a png at every step it tries, 3 MB as a jpeg.
    const weights = decoder({ width: 2000, height: 1500 })
    const heavy = { ...weights, scale: async (_f: Blob, w: number, h: number, type: string) => (weights.scaled.push([w, h, type]), new Blob([Uint8Array.from([...(type === 'image/jpeg' ? JPEG : PNG), ...new Array(type === 'image/jpeg' ? (w * h) / 2 : MOST_SENT_BYTES).fill(2)])], { type })) }
    const { taken } = await takePictures([file('big.png', PNG, 5 * 1024 * 1024)], 0, heavy)
    expect(taken).toMatchObject([{ mediaType: 'image/jpeg', smaller: true }])
    expect(weights.scaled.at(-1)![2]).toBe('image/jpeg')
  })

  it('refuses in words when nothing it tries fits', async () => {
    const flat = decoder({ width: 3000, height: 1000 }, () => MOST_SENT_BYTES)
    const { taken, refused } = await takePictures([file('big.png', PNG, 5 * 1024 * 1024)], 0, flat)
    expect(taken).toEqual([])
    expect(refused).toEqual(['big.png cannot be made small enough to send (4 MiB and 2000 px on its long edge at most).'])
  })

  it('refuses a picture that the decoder cannot make smaller', async () => {
    const cannot: Decoder = { size: async () => ({ width: 5000, height: 10 }), scale: async () => null }
    const { refused } = await takePictures([file('wide.jpg', JPEG)], 0, cannot)
    expect(refused).toEqual(['wide.jpg cannot be made small enough to send (4 MiB and 2000 px on its long edge at most).'])
  })
})
