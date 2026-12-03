// A pin that main puts on a ref, with no click to give its point: in the middle of what the 3D view draws of the ref.
// The agent's `mark_add` asks for one, and the person's "Pin a note here" beside what applies to an item.

import type { Mark } from '@molda/sdk'
import type { ProjectInfo } from '../shared/project'
import { notRef, parseRef } from '../shared/ref'
import { parseView } from '../shared/views'
import type { Items } from './items'
import type { MarkStore } from './marks'
import { refCentre } from './refCentre'
import type { SceneDesk } from './sceneContent'

/** The most parts a refusal names. */
const MOST_NAMED = 20

export interface PinRefDeps {
  items: Pick<Items, 'list'>
  scene: Pick<SceneDesk, 'drawing'>
  marks: Pick<MarkStore, 'add'>
}

export type Pinned = { ok: true; mark: Mark; point: readonly number[] } | { ok: false; problem: string }

export async function pinOnRef(deps: PinRefDeps, project: ProjectInfo, ref: string, note: string, by: 'person' | 'agent'): Promise<Pinned> {
  const refused = (problem: string): Pinned => ({ ok: false, problem })
  const parsed = parseRef(ref)
  if (!parsed) return refused(notRef(ref))
  const { item, rest } = parsed
  const items = (await deps.items.list(project)).map((one) => ({ id: one.id, views: [] }))
  if (!items.some((one) => one.id === item)) {
    const there = parseView(item, items)
    return refused('problem' in there ? there.problem : `There is no item ${JSON.stringify(item)}.`)
  }
  const drawing = await deps.scene.drawing(project, item)
  if (!drawing.ok) return refused(`No pin can be put on ${ref}: ${item} draws nothing in 3D (${drawing.problem}).`)
  const centre = refCentre(drawing.glb, drawing.refs, rest, drawing.space)
  if (!centre.ok && 'problem' in centre) return refused(`No pin can be put on ${ref}: ${centre.problem}.`)
  if (!centre.ok) {
    const named = centre.rests.slice(0, MOST_NAMED).map((one) => `${item}/${one}`)
    const more = centre.rests.length > named.length ? `, and ${centre.rests.length - named.length} more` : ''
    const draws = named.length ? `It draws ${named.join(', ')}${more}.` : 'It names no part of it.'
    return refused(`The 3D view draws nothing of ${item} that is ${ref}, so no pin can be put on it. ${draws}`)
  }
  const mark = await deps.marks.add(project.id, { item, anchor: { in: 'scene', ref, point: centre.point }, note, by })
  return { ok: true, mark, point: centre.point }
}
