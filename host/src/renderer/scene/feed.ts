// What a scene is fed: the items it is to draw, each with what main says to draw of it, and whether that is of an older
// build than one that has failed since. Main is asked again each time the list is read again, and when it says an
// item's content has changed. What was drawn stays until the answer.

import { ORIGIN } from '@molda/sdk'
import type { AlternateAnswer, Bridge, ContentAnswer } from '../../shared/bridge'
import type { ItemState } from '../../shared/items'
import { type Builds, staleWords } from '../state/builds'
import { reason } from '../ui/reason'
import type { Content, SceneItem } from './content'

type Answered = Extract<ContentAnswer, { ok: true }>

/** The main content, of what main answered. */
const mainContent = ({ glb, refs, version, space, covers, legend, build }: Answered): Content => ({
  glb,
  refs,
  version,
  ...(space ? { space } : {}),
  ...(covers ? { covers } : {}),
  ...(legend ? { legend } : {}),
  ...(build ? { build } : {})
})

/**
 * An alternate of that build, with a ref map that names nothing, since it has none, and no `covers`; null for one that
 * cannot be drawn.
 */
function alternateContent(one: AlternateAnswer, { build }: Answered): Content | null {
  if (!one.ok) return null
  const { glb, version, space, legend, name, label } = one
  return {
    glb,
    refs: { format: 1, nodes: {}, ranges: [] },
    version,
    ...(space ? { space } : {}),
    ...(legend ? { legend } : {}),
    ...(build ? { build } : {}),
    alternate: { name, label }
  }
}

/** A reason as it is said between parentheses. */
const clause = (words: string | undefined): string | undefined => words?.replace(/\.$/, '')

export class SceneFeed {
  private items: ItemState[] = []
  private readonly answers = new Map<string, ContentAnswer>()
  /** The last ask of each item: an answer to an older one is dropped. */
  private readonly asked = new Map<string, number>()
  private count = 0
  /** By item id: what is said of one whose content is stale. */
  private stale = new Map<string, string>()
  private disposed = false
  private chosen: Readonly<Record<string, string>> = {}
  private ghostly: ReadonlySet<string> = new Set()
  private readonly off: () => void

  constructor(
    private readonly projectId: string,
    private readonly bridge: Bridge['scene'],
    private readonly push: (items: SceneItem[]) => void
  ) {
    this.off = bridge.onChanged((m) => {
      if (m.projectId === projectId && this.items.some((item) => item.id === m.itemId && item.state === 'ready')) this.ask(m.itemId)
    })
  }

  /**
   * The items to draw. Main is asked for each that is ready, unless `again` is false, which asks only for those it has
   * not been asked of: for items that only stand somewhere else.
   */
  set(items: ItemState[], again = true): void {
    this.items = items
    for (const id of [...this.asked.keys()]) {
      if (items.some((item) => item.id === id && item.state === 'ready')) continue
      this.asked.delete(id)
      this.answers.delete(id)
    }
    this.send()
    for (const item of items) if (item.state === 'ready' && (again || !this.asked.has(item.id))) this.ask(item.id)
  }

  /**
   * Which items are drawn as an alternate of their build from now on, each by the alternate's name, by item id: every
   * other is drawn as its main content, and so is one whose build has no such name. Only an item's own 3D view, and a
   * picture asked for one, say any.
   */
  show(chosen: Readonly<Record<string, string>>): void {
    this.chosen = { ...chosen }
    this.send()
  }

  /** Which items are drawn as ghosts from now on, by id: what "Only" took away. Nothing of theirs is read again. */
  ghosts(ids: ReadonlySet<string>): void {
    const same = ids.size === this.ghostly.size && [...ids].every((id) => this.ghostly.has(id))
    this.ghostly = new Set(ids)
    if (!same) this.send()
  }

  /** How the builds stand. */
  builds(states: Builds): void {
    const next = new Map<string, string>()
    for (const { id } of this.items) {
      const words = Object.hasOwn(states, id) ? staleWords(states[id]) : undefined
      if (words) next.set(id, words)
    }
    const same = next.size === this.stale.size && [...next].every(([id, words]) => this.stale.get(id) === words)
    this.stale = next
    if (!same) this.send()
  }

  private ask(id: string): void {
    const ask = ++this.count
    this.asked.set(id, ask)
    const take = (answer: ContentAnswer): void => {
      if (this.disposed || this.asked.get(id) !== ask) return
      this.answers.set(id, answer)
      this.send()
    }
    void this.bridge.content(this.projectId, id).then(take, (e: unknown) => take({ ok: false, problem: reason(e) }))
  }

  private send(): void {
    if (this.disposed) return
    this.push(
      this.items.map(({ id, toolkit, kind, frame, placedWith, state, problem }) => {
        const answer = state === 'ready' ? this.answers.get(id) : undefined
        const stale = this.stale.get(id)
        const name = Object.hasOwn(this.chosen, id) ? this.chosen[id] : undefined
        const other = answer?.ok && name !== undefined ? answer.alternates?.find((one) => one.name === name) : undefined
        const content = other ? alternateContent(other, answer as Answered) : answer?.ok ? mainContent(answer) : null
        const wrong = other?.ok === false ? `the alternate "${other.label}": ${other.problem}` : answer?.ok === false ? answer.problem : undefined
        return {
          ...(this.ghostly.has(id) ? { ghost: true as const } : {}),
          ...(stale ? { stale } : {}),
          ...(answer?.ok === false && answer.empty ? { empty: true as const } : {}),
          id,
          toolkit,
          kind,
          // One that is not placed stands at the origin on its own page and in a picture of it alone.
          frame: frame ?? ORIGIN,
          ...(placedWith ? { placedWith } : {}),
          content,
          problem: clause(state !== 'ready' ? (problem ?? 'this item is not ready') : wrong)
        }
      })
    )
  }

  dispose(): void {
    this.disposed = true
    this.off()
  }
}
