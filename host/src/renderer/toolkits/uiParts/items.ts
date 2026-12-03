// `UiHost.items`: the project's items, and a new one from what the person did in a toolkit's UI.

import type { UiHost } from '@molda/sdk/ui'
import { jsonBody } from '../../../shared/uiBody'
import { itemsStore } from '../../state/items'
import { store } from '../../state/store'
import type { UiPartContext } from './part'

export function itemsPart({ toolkit, check }: UiPartContext): UiHost['items'] {
  return {
    list: () => {
      check()
      return (itemsStore.getState().list ?? []).map(({ id, toolkit: of, kind }) => ({ id, toolkit: of, kind }))
    },
    create: async (spec) => {
      check()
      const project = store.getState().project
      if (!project) throw new Error('No project is open.')
      const kind = (spec as { kind?: unknown } | undefined)?.kind
      if (typeof kind !== 'string') throw new Error('items.create takes { kind, id?, reference?, input?, pick? }')
      if (!toolkit.items.some((one) => one.kind === kind)) throw new Error(`items.create: toolkit.json does not list the kind "${kind}"`)
      // Refused here, so that nothing of it is sent.
      const read = jsonBody(spec)
      if (!read.ok) throw new Error(read.problem)
      // Main asks for the file and for the person's yes, and makes the item. What it made is the answer, also to a
      // toolkit released meanwhile: the item is there.
      return window.molda.items.createFor(project.id, toolkit.id, read.body)
    }
  }
}
