// The parts of a scene's content that the person may show and hide: the nodes its ref maps name, each by its ref. And
// what showing, hiding and showing one only ask of the scene controls (`SceneControls.hidden`), which `controls.ts`
// applies. What is hidden that is no part listed here, as a toolkit may hide, stays as it is.

import type { Ref } from '@molda/sdk'
import type { Object3D } from 'three'
import type { RefMap } from '../../shared/refMap'
import { COLOUR, NODE } from './picking'

export interface ScenePart {
  /** The part it is listed under in the tree: the nearest it is within; none for one within no part. */
  parent?: Ref
  /** The colour of its own mesh's material; none for one that has no mesh but those of parts within it. */
  colour?: string
  /** Of a content drawn from a build, its number. */
  build?: number
  ref: Ref
  item: string
  /** The ref without its item. */
  name: string
  /** The refs of the parts that a node of this one is within: hidden, they hide it too. */
  above: Ref[]
  /** Its item's content is covered by a follower's, so it is not drawn. */
  covered: boolean
}

/** The parts of one item's content, in the order of its nodes. */
export function partsIn(root: Object3D, map: RefMap, item: string, covered: boolean, build?: number): ScenePart[] {
  const found = new Map<Ref, ScenePart>()
  const walk = (object: Object3D, above: Ref[]): void => {
    const node = object.userData[NODE] as string | undefined
    let within = above
    if (node !== undefined && object !== root && Object.hasOwn(map.nodes, node)) {
      const name = map.nodes[node]!
      const ref = `${item}/${name}`
      let part = found.get(ref)
      if (!part) {
        // Taken from those listed already, so that no part is ever listed under itself.
        const parent = above.findLast((one) => one !== ref)
        found.set(ref, (part = { ref, item, name, above: [], covered, ...(parent === undefined ? {} : { parent }), ...(build === undefined ? {} : { build }) }))
      }
      for (const one of above) if (one !== ref && !part.above.includes(one)) part.above.push(one)
      within = [...above, ref]
    }
    const colour = object.userData[COLOUR] as string | undefined
    const own = within.at(-1)
    if (colour !== undefined && own !== undefined) found.get(own)!.colour ??= colour
    for (const child of object.children) walk(child, within)
  }
  walk(root, [])
  return [...found.values()]
}

export interface PartNode {
  part: ScenePart
  children: PartNode[]
}

/** Parts as a tree, each under the one it is listed under, in their order. */
export function partTree(parts: readonly ScenePart[]): PartNode[] {
  const nodes = new Map<Ref, PartNode>(parts.map((part) => [part.ref, { part, children: [] }]))
  const top: PartNode[] = []
  for (const node of nodes.values()) (nodes.get(node.part.parent ?? '')?.children ?? top).push(node)
  return top
}

/** What each item's controls hide. */
export type HiddenOf = (item: string) => readonly Ref[]
/** What each item named is to hide from now on. */
export type Hidden = Record<string, Ref[]>

/** Whether a part is drawn: neither it nor one it is within is hidden. */
export const isShown = (part: ScenePart, hidden: readonly Ref[]): boolean => ![part.ref, ...part.above].some((ref) => hidden.includes(ref))

/** Shows a part, with what it is within, or hides it. */
export function showPart(parts: readonly ScenePart[], hiddenOf: HiddenOf, ref: Ref, shown: boolean): Hidden {
  const part = parts.find((one) => one.ref === ref)
  if (!part) return {}
  const hidden = hiddenOf(part.item)
  const off = new Set([part.ref, ...part.above])
  return { [part.item]: shown ? hidden.filter((one) => !off.has(one)) : [...hidden.filter((one) => one !== ref), ref] }
}

/** Hides a group, or shows all of it again: itself, what it is within and every part within it. */
export function showGroup(parts: readonly ScenePart[], hiddenOf: HiddenOf, ref: Ref, shown: boolean): Hidden {
  const group = parts.find((one) => one.ref === ref)
  if (!group || !shown) return showPart(parts, hiddenOf, ref, shown)
  const off = new Set([ref, ...group.above, ...parts.filter((one) => one.above.includes(ref)).map((one) => one.ref)])
  return { [group.item]: hiddenOf(group.item).filter((one) => !off.has(one)) }
}

/** What each item of the parts hides with these of its parts hidden, and all else it hid that is no part. */
function hiding(parts: readonly ScenePart[], hiddenOf: HiddenOf, off: (part: ScenePart) => boolean): Hidden {
  const listed = new Set(parts.map((part) => part.ref))
  return Object.fromEntries(
    [...new Set(parts.map((part) => part.item))].map((item) => [
      item,
      [...hiddenOf(item).filter((ref) => !listed.has(ref)), ...parts.filter((part) => part.item === item && off(part)).map((part) => part.ref)]
    ])
  )
}

/**
 * Shows one part only: every other part of every item is hidden, but those it is within and those within it. Of covered
 * content too, which would else be drawn again once what covers it is hidden whole.
 */
export function onlyPart(parts: readonly ScenePart[], hiddenOf: HiddenOf, ref: Ref): Hidden {
  const chosen = parts.find((one) => one.ref === ref)
  if (!chosen) return {}
  return hiding(parts, hiddenOf, (part) => part !== chosen && !chosen.above.includes(part.ref) && !part.above.includes(ref))
}

export const showAllParts = (parts: readonly ScenePart[], hiddenOf: HiddenOf): Hidden => hiding(parts, hiddenOf, () => false)
