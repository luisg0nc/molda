// `host.shelf`: the kinds of entry a toolkit keeps on the shelf. What each toolkit has registered is held here, by the
// app it registered with, until it is released.

import type { MainHost, ShelfKindDef } from '@molda/sdk'
import type { HostParts } from '../mainHost'
import type { PartContext } from './part'

const KIND_NAME = /^[a-z][a-z0-9-]*$/

/** The shelf kinds of each toolkit, by its id and then by their names, for each app (its parts). */
const kinds = new WeakMap<HostParts, Map<string, Map<string, ShelfKindDef>>>()

export function shelfPart({ manifest, parts, check }: PartContext): MainHost['shelf'] {
  return {
    registerKind: (def) => {
      check()
      const { kind, name, into, read, place, preview } = def
      if (typeof kind !== 'string' || !KIND_NAME.test(kind)) throw new Error(`${JSON.stringify(kind)} is no name of a shelf kind: small letters, digits and hyphens, a letter first`)
      if (typeof name !== 'string' || !name.trim()) throw new Error(`the shelf kind ${kind} needs a name`)
      if (!Array.isArray(into) || into.length === 0) throw new Error(`the shelf kind ${kind} names the item kinds it goes into`)
      const other = into.find((one) => !manifest.items.some((item) => item.kind === one))
      if (other !== undefined) throw new Error(`toolkit.json does not list the item kind ${JSON.stringify(other)}`)
      if (typeof read !== 'function' || typeof place !== 'function') throw new Error(`the shelf kind ${kind} needs a read and a place`)
      if (preview !== undefined && typeof preview !== 'function') throw new Error(`the shelf kind ${kind} has a preview that is not a function`)
      let all = kinds.get(parts)
      if (!all) kinds.set(parts, (all = new Map()))
      let mine = all.get(manifest.id)
      if (!mine) all.set(manifest.id, (mine = new Map()))
      if (mine.has(kind)) throw new Error(`shelf.registerKind is called once for ${JSON.stringify(kind)}`)
      mine.set(kind, {
        kind,
        name,
        into: [...into],
        read: (...args) => read.apply(def, args),
        place: (...args) => place.apply(def, args),
        ...(preview ? { preview: (...args) => preview.apply(def, args) } : {})
      })
    }
  }
}

/** The shelf kinds the toolkit of this id has registered, in the order it did: none for one that has no host. */
export function shelfKindsOf(id: string, parts: HostParts): ReadonlyMap<string, ShelfKindDef> {
  return kinds.get(parts)?.get(id) ?? new Map()
}

export function releaseShelfKinds(id: string, parts: HostParts): void {
  kinds.get(parts)?.delete(id)
}
