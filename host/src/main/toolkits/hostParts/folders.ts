// `host.folders`: the folders with no `molda.json` that a toolkit knows. Each toolkit's recognizer is held here, by the
// app it registered with, until it is released.

import type { MainHost } from '@molda/sdk'
import type { Recognizer } from '../../folders'
import type { HostParts } from '../mainHost'
import type { PartContext } from './part'

const recognizers = new WeakMap<HostParts, Map<string, Recognizer>>()

export function foldersPart({ manifest, parts, check }: PartContext): MainHost['folders'] {
  return {
    recognize: (fn) => {
      check()
      if (typeof fn !== 'function') throw new Error('folders.recognize takes a function')
      let all = recognizers.get(parts)
      if (!all) recognizers.set(parts, (all = new Map()))
      const { id, name, items } = manifest
      if (all.has(id)) throw new Error('folders.recognize is called once')
      all.set(id, { toolkit: id, name, kinds: items.map(({ kind, name: kindName }) => ({ kind, name: kindName })), recognize: fn })
    }
  }
}

/** The recognizers of the toolkits that have registered one and are not released. */
export function recognizersOf(parts: HostParts): Recognizer[] {
  return [...(recognizers.get(parts)?.values() ?? [])]
}

export function releaseRecognizer(id: string, parts: HostParts): void {
  recognizers.get(parts)?.delete(id)
}
