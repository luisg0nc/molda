import { describe, expect, test } from 'vitest'
import { pngOf } from '../test/png'
import { DEFAULT_SIZE, MAX_PICTURE_BYTES, MAX_SIZE, MIN_SIZE, pictureProblem, pictureSize } from './look'

describe('the size of a picture', () => {
  test('is 1280 by 800 when none is asked', () => {
    expect([MIN_SIZE, MAX_SIZE, DEFAULT_SIZE]).toEqual([400, 2000, 1280])
    expect(pictureSize()).toEqual({ width: 1280, height: 800 })
  })

  test.each<[number, number, number]>([
    [400, 400, 250],
    [2000, 2000, 1250],
    [1000, 1000, 625],
    [401, 401, 251]
  ])('has the long side %i and is 16:10', (size, width, height) => {
    expect(pictureSize(size)).toEqual({ width, height })
  })
})

describe('what a capture answers', () => {
  const size = { width: 1280, height: 800 }
  const picture = (over: object = {}) => ({ data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800, ...over })

  test('is taken when it is a PNG of the size asked', () => {
    expect(pictureProblem(picture(), size)).toBeNull()
    expect(pictureProblem(picture({ data: pngOf(1280, 800, MAX_PICTURE_BYTES) }), size)).toBeNull()
  })

  const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(0)])
  test.each<[string, unknown, string]>([
    ['nothing', undefined, 'it is not a PNG'],
    ['a JPEG', picture({ data: JPEG, mimeType: 'image/jpeg' }), 'it is not a PNG'],
    ['a JPEG that calls itself a PNG', picture({ data: JPEG }), 'it is not a PNG'],
    ['data that is no bytes', picture({ data: 'aGVsbG8=' }), 'it is not a PNG'],
    ['too few bytes for a header', picture({ data: pngOf(1280, 800).slice(0, 20) }), 'it is not a PNG'],
    ['a PNG of another size', picture({ data: pngOf(640, 400) }), 'it is 640x400, not 1280x800'],
    ['one that says another size', picture({ width: 640, height: 400 }), 'it says it is 640x400, not 1280x800'],
    ['one over 8 MB', picture({ data: pngOf(1280, 800, MAX_PICTURE_BYTES + 1) }), 'it is over 8 MB']
  ])('is refused when it is %s', (_name, answer, problem) => {
    expect(pictureProblem(answer, size)).toBe(problem)
  })
})
