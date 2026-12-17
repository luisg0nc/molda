import type { Ref, Surface } from '@molda/sdk'
import type { Mesh } from 'three'
import { describe, expect, test } from 'vitest'
import type { FaceHit } from '../scene/measure'
import { NO_SIZES, pressFace, type SizesState } from './sizes'
import { followSizes, type SizesFollowDeps } from './sizesFollow'

const hole: Surface = { type: 'cylinder', at: [5, 0, 0], direction: [0, 0, 1], radius: 4 }
const flat: Surface = { type: 'plane', at: [0, -10, 0], normal: [0, -1, 0] }

const face = (over: Partial<FaceHit> = {}): FaceHit => ({
  item: 'lamp', ref: 'lamp/H1', part: 'lamp/body', build: 1, point: [9, 0, 0], surface: hole, alternate: false, mesh: {} as Mesh, triangles: [4], ...over
})

/** A promise and what settles it, for an answer that comes when the test says. */
function later<T>(): { promise: Promise<T>; settle(value: T): void } {
  let settle!: (value: T) => void
  return { promise: new Promise<T>((done) => (settle = done)), settle }
}
const turn = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

function world(start: SizesState) {
  let state = start
  let build = 1
  const carries: Array<{ from: number; refs: Ref[]; answer: ReturnType<typeof later<{ build: number; refs: Record<Ref, Ref | null> } | null>> }> = []
  const deps: SizesFollowDeps = {
    read: () => state,
    put: (next) => void (state = next),
    change: (fn) => void (state = fn(state) ?? state),
    status: () => ({ drawn: ['lamp'], loading: false }),
    buildDrawn: () => build,
    // The face a ref names in the build drawn: the same hole, renamed with the build.
    faceOfRef: (_item, ref) => face({ ref, build }),
    surface: async () => null,
    carry: (_item, from, refs) => {
      const answer = later<{ build: number; refs: Record<Ref, Ref | null> } | null>()
      carries.push({ from, refs, answer })
      return answer.promise
    }
  }
  return { deps, state: () => state, build: (to: number) => void (build = to), carries }
}

describe('the sizes of a scene', () => {
  test('follow two builds that come quickly to the newest, taking the one that came while another was taken', async () => {
    const at = world(pressFace(NO_SIZES, face(), 1)!)
    const sizes = followSizes(at.deps)
    at.build(2)
    sizes.follow()
    expect(at.carries).toHaveLength(1)
    // Build 3 lands while 2 is being taken: passed over for now.
    at.build(3)
    sizes.follow()
    expect(at.carries).toHaveLength(1)
    // The answer is of build 2, which is no longer drawn: nothing is taken of it, and 3 is asked for.
    at.carries[0]!.answer.settle({ build: 2, refs: { 'lamp/H1': 'lamp/H2' } })
    await turn()
    expect(at.carries).toHaveLength(2)
    expect(at.carries[1]).toMatchObject({ from: 1, refs: ['lamp/H1'] })
    at.carries[1]!.answer.settle({ build: 3, refs: { 'lamp/H1': 'lamp/H3' } })
    await turn()
    expect(at.state().sizes[0]!.a).toMatchObject({ ref: 'lamp/H3', build: 3 })
    expect(at.carries).toHaveLength(2)
  })

  test('let a first face that waits go when the tool is no longer Measure, and when the scene is left', () => {
    const at = world(pressFace(NO_SIZES, face({ ref: 'lamp/F1', surface: flat }), 1)!)
    const sizes = followSizes(at.deps)
    expect(at.state().first?.ref).toBe('lamp/F1')
    sizes.tool('measure')
    expect(at.state().first?.ref).toBe('lamp/F1')
    sizes.tool('pin')
    expect(at.state().first).toBeNull()
    at.deps.put(pressFace(at.state(), face({ ref: 'lamp/F1', surface: flat }), 2)!)
    sizes.stop()
    expect(at.state().first).toBeNull()
  })

  test('ask each face of its toolkit once, and take nothing that comes back after the scene was left', async () => {
    const at = world(pressFace(NO_SIZES, face(), 1)!)
    const asked: string[] = []
    const answer = later<Surface | null>()
    at.deps.surface = (ref, build) => {
      asked.push(`${ref}@${build}`)
      return answer.promise
    }
    const sizes = followSizes(at.deps)
    sizes.ask()
    sizes.ask()
    expect(asked).toEqual(['lamp/H1@1'])
    sizes.stop()
    answer.settle({ ...hole, radius: 4.0001 })
    await turn()
    expect(at.state().sizes[0]!.a.exact).toBe(false)
  })
})
