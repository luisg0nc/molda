// What the window may ask about the sizes the person measures: its part of `Bridge`.

import type { MeasuredSize, Ref, Surface } from '@molda/sdk'

export interface SizesBridge {
  sizes: {
    /** What face the ref is in this good build, as its item's toolkit says; null where it says nothing, or says it badly or too late. */
    surface(projectId: string, ref: Ref, build: number): Promise<Surface | null>
    /**
     * What refs of build `from` of the item have become in its newest good build, which `build` names: null for one with
     * no like. With no newer build, or a kind that carries nothing, they are what they were.
     */
    carry(projectId: string, item: string, from: number, refs: Ref[]): Promise<{ build: number; refs: Record<Ref, Ref | null> }>
    /** The name of the check that would hold this size at each build; null where nothing checks it. */
    checkedBy(projectId: string, size: MeasuredSize): Promise<string | null>
    /**
     * Keeps the size as a requirement of the person's, in their words, checked where a check takes it. `of` is the build
     * each ref was measured in, by the ref. What cannot be kept is said in words.
     */
    keep(projectId: string, size: MeasuredSize, of: Record<string, number>, held: { target: number; tolerance?: number }, words: string): Promise<{ id: string } | { problem: string }>
  }
}
