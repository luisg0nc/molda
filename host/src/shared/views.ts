// The views a project can be asked to show: the Map, the Assembly, an item, and a view of an item.

import type { SceneControls } from '@molda/sdk'

export type ViewName ='map' | 'assembly' | string

/** What main asks the window to show: a view of its project and, with a ref, what to do with it there. */
export interface ShowRequest {
  projectId: string
  view: ViewName
  ref: string | null
  /** `frame`: the ref is framed in the view's scene. `select`: it is selected, for a view that is no scene. */
  how: 'frame' | 'select'
  /** A place of the view that is no ref, such as a problem's `at`: the view is passed its data (`ViewContext.onShow`). */
  at?: { data: unknown }
  /**
   * A toolkit's (`host.scene.show`): the scene controls each of these items is to have in the window, by item id. Each
   * is drawn with the fields given and none of the others, as a picture with them would be.
   */
  controls?: Record<string, Partial<SceneControls>>
}

/** What the window answers: it shows it, or the person is busy and it is offered to them. */
export interface ShowAnswer {
  outcome: 'shown' | 'offered'
  /** For a ref framed in a scene: false when the scene drew nothing of it. Absent where that is not known. */
  nothingDrawn?: boolean
}

/** The names that are there, for the person and the agent to choose from. */
const named = (some: string, names: string[], none: string): string => (names.length ? `${some} ${names.join(', ')}.` : none)

/**
 * Reads the name of a view (`map`, `assembly`, `<item>` or `<item>/<view id>`) against the project's items and the
 * views each has. A name of nothing is a problem, which says what there is.
 */
export function parseView(
  view: string,
  items: Array<{ id: string; views: string[] }>
): { kind: 'map' } | { kind: 'assembly' } | { kind: 'item'; item: string; view: string | null } | { problem: string } {
  if (view === 'map' || view === 'assembly') return { kind: view }
  const slash = view.indexOf('/')
  const id = slash < 0 ? view : view.slice(0, slash)
  const item = items.find((one) => one.id === id)
  if (!item) {
    const there = named('The items are', items.map((one) => one.id), 'The project has no items.')
    return { problem: `There is no item ${JSON.stringify(id)}. ${there}` }
  }
  if (slash < 0) return { kind: 'item', item: id, view: null }
  const asked = view.slice(slash + 1)
  if (item.views.includes(asked)) return { kind: 'item', item: id, view: asked }
  return { problem: `${id} has no view ${JSON.stringify(asked)}. ${named('Its views are', item.views, 'It has no views.')}` }
}
