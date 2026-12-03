// `host.library`: the libraries a toolkit has registered. What each toolkit has registered is held here, by the app it
// registered with, until it is released. The definitions are the toolkit's own code: they are held, not trusted
// (`desk.ts` is what calls them, and checks what they answer).

import type { LibraryDef } from '@molda/sdk'
import { MOST_LIBRARIES } from '../../shared/library'
import type { HostParts } from '../toolkits/mainHost'
import type { PartContext } from '../toolkits/hostParts/part'

const LIBRARY_ID = /^[a-z][a-z0-9-]*$/

/** A library as it is held: its definition, called as its own, and the checks it needs. */
export interface HeldLibrary {
  id: string
  name: string
  needs: readonly string[]
  search: LibraryDef['search']
  describe: LibraryDef['describe']
  preview?: LibraryDef['preview']
}

/** The libraries of each toolkit, by its id and then by their ids, for each app (its parts). */
const held = new WeakMap<HostParts, Map<string, Map<string, HeldLibrary>>>()

/**
 * Registers a library for the toolkit whose host this is, and says which readiness checks it needs: the host holds each
 * to the toolkit's optional ones, as a tool's, when `activate` has returned. It throws for a bad id, one registered
 * already, a ninth library, a `needs` that is no list of ids and a definition without a `search` and a `describe`.
 */
export function registerLibrary({ manifest, parts, check }: PartContext, def: LibraryDef, vet: (needs: readonly string[]) => void = () => {}): readonly string[] {
  check()
  const { id, name, needs, search, describe, preview } = (typeof def === 'object' && def !== null ? def : {}) as Partial<LibraryDef>
  if (typeof id !== 'string' || !LIBRARY_ID.test(id)) throw new Error(`${JSON.stringify(id)} is no id of a library: small letters, digits and hyphens, a letter first`)
  if (typeof name !== 'string' || !name.trim()) throw new Error(`the library ${id} needs a name`)
  if (typeof search !== 'function' || typeof describe !== 'function') throw new Error(`the library ${id} needs a search and a describe`)
  if (preview !== undefined && typeof preview !== 'function') throw new Error(`the library ${id} has a preview that is not a function`)
  if (needs !== undefined && (!Array.isArray(needs) || !needs.every((one) => typeof one === 'string'))) throw new Error('needs is a list of check ids')
  let all = held.get(parts)
  if (!all) held.set(parts, (all = new Map()))
  let mine = all.get(manifest.id)
  if (!mine) all.set(manifest.id, (mine = new Map()))
  if (mine.has(id)) throw new Error(`library.register is called once for ${JSON.stringify(id)}`)
  if (mine.size >= MOST_LIBRARIES) throw new Error(`a toolkit has at most ${MOST_LIBRARIES} libraries`)
  const own = def as LibraryDef
  const kept = [...(needs ?? [])]
  // What the toolkit's checks say of `needs`, where that is known already: a library that fails it is not held.
  vet(kept)
  mine.set(id, {
    id,
    name,
    needs: kept,
    search: (...args) => search.apply(own, args),
    describe: (...args) => describe.apply(own, args),
    ...(preview ? { preview: (...args) => preview.apply(own, args) } : {})
  })
  return kept
}

/** The libraries the toolkit of this id has registered, in the order it did: none for one that has no host. */
export function librariesOf(id: string, parts: HostParts): ReadonlyMap<string, HeldLibrary> {
  return held.get(parts)?.get(id) ?? new Map()
}

export function releaseLibraries(id: string, parts: HostParts): void {
  held.get(parts)?.delete(id)
}
