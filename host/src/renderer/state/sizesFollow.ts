// What keeps a scene's sizes with what it draws, apart from React: each face asked of its toolkit once, the sizes taken
// again after a new build of an item (and again after that, for a build that came while one was being taken), let go
// with an item that leaves, and a first face that waits let go when Measure is put down or the scene is left. The rules
// are `sizes.ts`'s; `ui/bench/useSizes.ts` hands in the scene and the bridge.

import type { Ref, Surface, Vec3 } from '@molda/sdk'
import type { FaceHit } from '../scene/measure'
import { afterBuild, endOf, faceKey, type SizeEnd, type SizesState, withAnswers, withoutItem } from './sizes'

export interface SizesFollowDeps {
  read(): SizesState
  put(state: SizesState): void
  change(change: (now: SizesState) => SizesState | null): void
  /** What the scene draws, and whether it is still reading some. */
  status(): { drawn: readonly string[]; loading: boolean }
  buildDrawn(item: string): number | undefined
  faceOfRef(item: string, ref: Ref, near: Vec3): FaceHit | null
  /** The toolkit's answer for a face; null for none. */
  surface(ref: Ref, build: number): Promise<Surface | null>
  /** What refs of an older build of an item have become in its newest; null where it cannot say. */
  carry(item: string, from: number, refs: Ref[]): Promise<{ build: number; refs: Record<Ref, Ref | null> } | null>
}

export interface SizesFollow {
  /** Looks at what the scene draws now: an item gone, or a new build of one. */
  follow(): void
  /** Asks the toolkits for the faces not yet asked about, and gives each its answer. */
  ask(): void
  /** The tool in hand changed: a first face that waits is let go unless it is Measure. */
  tool(tool: string): void
  /** The scene is left: a first face that waits is let go, and nothing that comes back after changes anything. */
  stop(): void
}

/** The ends of a scene's sizes, its first face too. */
export const endsOf = (state: SizesState): SizeEnd[] => [...state.sizes.flatMap((size) => [size.a, ...(size.b ? [size.b] : [])]), ...(state.first ? [state.first] : [])]

const letGo = (now: SizesState): SizesState | null => (now.first ? { ...now, first: null } : null)

export function followSizes(deps: SizesFollowDeps): SizesFollow {
  let stopped = false
  /** Faces already asked of their toolkit, by `faceKey`: each once. */
  const asked = new Set<string>()
  /** What they answered: a face pressed again takes it from here. */
  const answers = new Map<string, Surface>()
  /** Items whose new build is being taken in, so that it is taken once at a time. */
  const taking = new Set<string>()

  const ask = (): void => {
    if (stopped) return
    deps.change((now) => withAnswers(now, answers))
    for (const end of endsOf(deps.read())) {
      const key = faceKey(end)
      if (key === null || end.exact || asked.has(key)) continue
      asked.add(key)
      void deps.surface(end.ref!, end.build!).then(
        (surface) => {
          if (!surface || stopped) return
          answers.set(key, surface)
          deps.change((now) => withAnswers(now, answers))
        },
        (e: unknown) => console.warn(`A face's surface was not asked: ${String(e)}`)
      )
    }
  }

  /** What a new build of an item has become of each face of it a size was on, by its ref, as the selection's are carried. */
  const retake = async (item: string, build: number, behind: SizeEnd[]): Promise<void> => {
    const carried = new Map<string, Ref | null>()
    for (const from of new Set(behind.map((end) => end.build!))) {
      const refs = [...new Set(behind.filter((end) => end.build === from && end.ref !== null).map((end) => end.ref!))]
      if (refs.length === 0) continue
      const answer = await deps.carry(item, from, refs).catch(() => null)
      for (const ref of refs) carried.set(`${from}\n${ref}`, answer && answer.build === build ? (answer.refs[ref] ?? null) : null)
    }
    // A newer build came meanwhile: the follow after this takes that one.
    if (stopped || deps.buildDrawn(item) !== build) return
    deps.change((now) => {
      const { state: after } = afterBuild(now, item, (end) => {
        if (end.build === build) return end
        const to = end.ref === null ? null : carried.get(`${end.build}\n${end.ref}`)
        const face = to ? deps.faceOfRef(item, to, end.point) : null
        const again = face && endOf(face)
        return again ? { ...again, build, ...(end.axis ? { axis: true as const } : {}) } : null
      })
      return after
    })
  }

  const follow = (): void => {
    if (stopped) return
    const { drawn, loading } = deps.status()
    let now = deps.read()
    for (const item of new Set(endsOf(now).map((end) => end.item))) {
      if (!drawn.includes(item)) {
        if (!loading) now = withoutItem(now, item)
        continue
      }
      const build = deps.buildDrawn(item)
      const behind = endsOf(now).filter((end) => end.item === item && build !== undefined && end.build !== undefined && end.build < build)
      if (behind.length === 0 || taking.has(item)) continue
      taking.add(item)
      void retake(item, build!, behind).finally(() => {
        taking.delete(item)
        // What was passed over while this was taken: a build that came meanwhile.
        follow()
      })
    }
    deps.put(now)
  }

  return {
    follow,
    ask,
    tool(tool) {
      if (!stopped && tool !== 'measure') deps.change(letGo)
    },
    stop() {
      if (stopped) return
      deps.change(letGo)
      stopped = true
    }
  }
}
