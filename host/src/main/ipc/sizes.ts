// The channels of the sizes the person measures: what face a ref is, what measured refs have become, which check would
// hold a size, and keeping one as a requirement. All are the window's, and what it gives is read by shape first.

import { z } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { MAX_REF } from '../../shared/ref'
import type { SizesDesk } from '../sizes'
import type { IpcSeam } from './seam'

/** More refs than a view holds measured at once. */
export const MOST_REFS_CARRIED = 1000

export type SizesIpcDesk = Pick<SizesDesk, 'surface' | 'carry' | 'checkedBy' | 'keep'>

const ref = z.string().max(MAX_REF)
const end = z.object({ ref, axis: z.literal(true).optional() })
const SIZE = z.object({
  measure: z.enum(['distance', 'angle', 'diameter', 'radius', 'wall']),
  a: end,
  b: end.optional(),
  at: z.tuple([z.number(), z.number(), z.number()]).optional(),
  value: z.number(),
  exact: z.boolean()
})
const OF = z.record(z.string(), z.number())
const HELD = z.object({ target: z.number(), tolerance: z.number().optional() })
const REFS = z.array(ref).max(MOST_REFS_CARRIED)
const BUILD = z.int().min(1)
const NO_SIZE = `That is no size ${APP_TITLE} can keep.`

export function registerSizesIpc({ handle, mustBeOpen }: IpcSeam, desk: SizesIpcDesk): void {
  handle('sizes:surface', (id: unknown, asked: unknown, build: unknown) => desk.surface(mustBeOpen(id), String(asked), Number(build)))
  handle('sizes:carry', (id: unknown, itemId: unknown, from: unknown, refs: unknown) => {
    const project = mustBeOpen(id)
    const build = BUILD.safeParse(from)
    const list = REFS.safeParse(refs)
    if (!build.success || !list.success) throw new Error('That is nothing to carry.')
    return desk.carry(project, String(itemId), build.data, list.data)
  })
  handle('sizes:checkedBy', (id: unknown, asked: unknown) => {
    const project = mustBeOpen(id)
    const size = SIZE.safeParse(asked)
    return size.success ? desk.checkedBy(project, size.data) : null
  })
  handle('sizes:keep', (id: unknown, asked: unknown, of: unknown, held: unknown, words: unknown) => {
    const project = mustBeOpen(id)
    const size = SIZE.safeParse(asked)
    const builds = OF.safeParse(of)
    const target = HELD.safeParse(held)
    if (!size.success || !builds.success || !target.success || typeof words !== 'string') return { problem: NO_SIZE }
    return desk.keep(project, size.data, builds.data, target.data, words)
  })
}
