import { describe, expect, test } from 'vitest'
import { pngOf } from '../test/png'
import { DEFAULT_SIZE, MAX_PICTURE_BYTES, MAX_SIZE, MIN_SIZE, pictureProblem, pictureSize, toolsLines } from './look'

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

describe("the lines of the person's view tools in a picture", () => {
  const items = new Set(['todo', 'ideas'])

  test('say the Explode, the Section and the sizes, in that order', () => {
    expect(
      toolsLines(
        { exploded: 'x', apart: ['todo'], section: { axis: 'z', at: 12.345, flip: false, whole: ['todo/title'] }, sizes: ['Distance from todo/front to ideas/front: 40.00 mm'] },
        true,
        items
      )
    ).toEqual([
      'The person has the Assembly exploded: the items that stand by themselves are moved apart along X, with what stands on each, so the picture is not of their places.',
      'The person has the parts of todo moved apart (Explode), so they are not drawn where they stand.',
      "The person's Section cuts the picture across Z at 12.3 mm, taking away what lies on its higher Z side. Left whole by it: todo/title.",
      'Sizes the person took here, not drawn in the picture: Distance from todo/front to ideas/front: 40.00 mm.'
    ])
    expect(toolsLines({ exploded: 'middle', section: { axis: 'x', at: -2, flip: true, whole: [] } }, true, items)).toEqual([
      'The person has the Assembly exploded: the items that stand by themselves are moved out from the middle of their places, with what stands on each, so the picture is not of their places.',
      "The person's Section cuts the picture across X at -2.0 mm, taking away what lies on its lower X side."
    ])
  })

  test('name at most 20 sizes, then count the rest', () => {
    const sizes = Array.from({ length: 23 }, (_, i) => `Wall of todo/F${i}: ≈ ${i}.0 mm`)
    const [line] = toolsLines({ sizes }, false, items)
    expect(line).toContain('Wall of todo/F19: ≈ 19.0 mm; and 3 more.')
    expect(line).not.toContain('todo/F20')
  })

  test("leave out what is not as it should be, an item's Explode of the Assembly, and items that are not the project's", () => {
    expect(toolsLines({ exploded: 'x' }, false, items)).toEqual([])
    expect(toolsLines({ exploded: true, apart: ['gone', 3], section: { axis: 'w', at: 1, flip: false }, sizes: 'Wall' }, true, items)).toEqual([])
    expect(toolsLines({ section: { axis: 'x', at: Number.NaN, flip: false } }, true, items)).toEqual([])
    expect(toolsLines(null, true, items)).toEqual([])
    expect(toolsLines({ sizes: ['  a\n  size  ', ''] }, true, items)).toEqual(['Sizes the person took here, not drawn in the picture: a size.'])
  })
})
