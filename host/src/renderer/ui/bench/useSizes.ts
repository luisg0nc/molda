// Measure in a scene of the app's: a press of the view while Measure is in hand, the toolkits asked for the faces they
// know, the sizes taken again after a new build of an item and let go with an item that leaves, and the faces of the
// chosen size lit. The rules are `state/sizes.ts`'s.

import { useEffect, useSyncExternalStore } from 'react'
import type { Ref } from '@molda/sdk'
import type { Scene } from '../../scene/Scene'
import { markActions } from '../../state/marks'
import { sceneTools } from '../../state/sceneTools'
import { afterBuild, endOf, pressFace, type SizeEnd, sizes, type SizesState, withoutItem, withSurface } from '../../state/sizes'

/** The ends of a scene's sizes, its first face too. */
const endsOf = (state: SizesState): SizeEnd[] => [...state.sizes.flatMap((size) => [size.a, ...(size.b ? [size.b] : [])]), ...(state.first ? [state.first] : [])]

/** Whose face a toolkit is asked about: its item, ref and build. */
const keyOf = (end: SizeEnd): string | null => (end.ref === null || end.build === undefined || end.alternate ? null : `${end.item}\n${end.ref}\n${end.build}`)

export function useSizes(scene: Scene | null, projectId: string, of: string): SizesState {
  const read = () => sizes.of(projectId, of)
  const state = useSyncExternalStore(sizes.subscribe, read, read)

  useEffect(() => {
    if (!scene) return
    const frameOf = (item: string) => scene.frameOf(item)
    /** Faces already asked of their toolkit, by item, ref and build: each once. */
    const asked = new Set<string>()
    const ask = (): void => {
      for (const end of endsOf(sizes.of(projectId, of))) {
        const key = keyOf(end)
        if (key === null || end.exact || asked.has(key)) continue
        asked.add(key)
        void window.molda.sizes.surface(projectId, end.ref!, end.build!).then(
          (surface) => {
            if (!surface) return
            const answered = (one: SizeEnd): SizeEnd => (keyOf(one) === key ? withSurface(one, surface) : one)
            sizes.change(projectId, of, (now) => ({
              ...now,
              sizes: now.sizes.map((size) => ({ ...size, a: answered(size.a), ...(size.b ? { b: answered(size.b) } : {}) })),
              first: now.first && answered(now.first)
            }))
          },
          (e: unknown) => console.warn(`A face's surface was not asked: ${String(e)}`)
        )
      }
    }

    const offClick = scene.onClick((_picked, at) => {
      if (markActions.tool() !== 'measure' || sceneTools.held() !== null) return
      sizes.change(projectId, of, (now) => pressFace(now, scene.faceAt(at.x, at.y), frameOf, sizes.nextId()))
    })

    /** Items whose new build is being taken in, so that it is taken once. */
    const taking = new Set<string>()
    const follow = (): void => {
      const { drawn, loading } = scene.status()
      let now = sizes.of(projectId, of)
      for (const item of new Set(endsOf(now).map((end) => end.item))) {
        if (!drawn.includes(item)) {
          if (!loading) now = withoutItem(now, item)
          continue
        }
        const build = scene.buildDrawn(item)
        const behind = endsOf(now).filter((end) => end.item === item && build !== undefined && end.build !== undefined && end.build < build)
        if (behind.length === 0 || taking.has(item)) continue
        taking.add(item)
        void retake(item, build!, behind).finally(() => taking.delete(item))
      }
      sizes.put(projectId, of, now)
    }
    /** What a new build of an item has become of each face of it a size was on, by its ref, as the selection's are carried. */
    const retake = async (item: string, build: number, behind: SizeEnd[]): Promise<void> => {
      const carried = new Map<string, Ref | null>()
      for (const from of new Set(behind.map((end) => end.build!))) {
        const refs = [...new Set(behind.filter((end) => end.build === from && end.ref !== null).map((end) => end.ref!))]
        if (refs.length === 0) continue
        const answer = await window.molda.sizes.carry(projectId, item, from, refs).catch(() => null)
        for (const ref of refs) carried.set(`${from}\n${ref}`, answer && answer.build === build ? (answer.refs[ref] ?? null) : null)
      }
      if (scene.buildDrawn(item) !== build) return
      sizes.change(projectId, of, (now) => {
        const { state: after } = afterBuild(now, item, (end) => {
          if (end.build === build) return end
          const to = end.ref === null ? null : carried.get(`${end.build}\n${end.ref}`)
          const face = to ? scene.faceOfRef(item, to, end.point) : null
          const again = face && endOf(face)
          return again ? { ...again, build, ...(end.axis ? { axis: true as const } : {}) } : null
        })
        return after
      })
    }

    follow()
    ask()
    const offs = [offClick, scene.onChange(follow), sizes.subscribe(ask)]
    return () => {
      for (const off of offs) off()
    }
  }, [scene, projectId, of])

  // The chosen size's faces, and a first face that waits, are lit.
  useEffect(() => {
    if (!scene) return
    const open = state.sizes.find((size) => size.id === state.open)
    const lit = [...(open ? [open.a, ...(open.b ? [open.b] : [])] : []), ...(state.first ? [state.first] : [])]
    scene.setLitFaces(lit)
    return () => scene.setLitFaces([])
  }, [scene, state])

  return state
}
