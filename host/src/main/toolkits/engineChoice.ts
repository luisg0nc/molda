// Where a toolkit's engines run on this computer, which the person chooses in the Toolkits room: here, or in its image.
// What the room is told of it, and the change, which ends the toolkit's engines and runs its checks again. Nothing is
// started or pulled by it: the next call of the toolkit's uses the new way.

import type { ToolkitEngine } from '../../shared/toolkits'
import type { ContainerOffer } from './container'
import type { RuntimeState } from './engine'

export type EngineWhere = 'native' | 'container'

export interface EngineChoiceDeps {
  /** The image the toolkit's manifest offers for this computer, whatever is chosen; null where none. */
  offer(id: string): ContainerOffer | null
  where(id: string): EngineWhere
  runtime(): Promise<RuntimeState>
  /** Keeps the choice in the config. */
  save(id: string, where: EngineWhere): Promise<void>
  endEngines(id: string): Promise<void>
  /** Runs its readiness checks again. */
  check(id: string): Promise<unknown>
  /** The items of the toolkit whose builds run or wait. */
  building(id: string): string[]
  /** Stops those builds, as a switch off would. */
  stopBuilds(id: string): void
  /** The list the window shows has changed. */
  changed(): void
  name(id: string): string
}

export type EngineChoiceAnswer = { ok: true } | { ok: false; problem: string; building?: string[] }

export function engineChoice(deps: EngineChoiceDeps) {
  return {
    /** What the room is told: whether there is a choice, what it is, and what runtime there is to run one. */
    async state(id: string): Promise<ToolkitEngine> {
      const offer = deps.offer(id)
      if (!offer) return { offers: false, where: deps.where(id), runtime: null }
      const runtime = await deps.runtime()
      return { offers: true, where: deps.where(id), runtime: runtime.found ? runtime.kind : null, ...(offer.megabytes ? { megabytes: offer.megabytes } : {}) }
    },

    /** The person's choice. `stopBuilds`: they said yes to stopping its builds that run. */
    async set(id: string, where: EngineWhere, opts: { stopBuilds?: boolean } = {}): Promise<EngineChoiceAnswer> {
      const name = deps.name(id)
      if (where !== 'native' && where !== 'container') return { ok: false, problem: `${String(where)} is no place an engine runs.` }
      if (deps.where(id) === where) return { ok: true }
      if (where === 'container') {
        if (!deps.offer(id)) return { ok: false, problem: `${name} offers no container for this computer.` }
        if (!(await deps.runtime()).found) return { ok: false, problem: `No Docker or Podman was found on this computer. Install one to run the engine of ${name} in a container.` }
      }
      const building = deps.building(id)
      if (building.length > 0 && !opts.stopBuilds) {
        const what = building.length === 1 ? `${building[0]} is building` : `${building.join(', ')} are building`
        return { ok: false, building, problem: `${what} with ${name}. Changing where its engine runs stops that build.` }
      }
      if (building.length > 0) deps.stopBuilds(id)
      await deps.save(id, where)
      await deps.endEngines(id)
      deps.changed()
      await deps.check(id)
      return { ok: true }
    }
  }
}

/**
 * Whether the toolkit runs its engines in a container, or one it uses through `host.use` (its `dependsOn`, and theirs)
 * does: what a long build of it may reach that is mounted with one project alone.
 */
export function reachesContainer(id: string, dependsOn: (id: string) => readonly string[], contained: (id: string) => boolean): boolean {
  const seen = new Set<string>()
  const reaches = (one: string): boolean => {
    if (seen.has(one)) return false
    seen.add(one)
    return contained(one) || dependsOn(one).some(reaches)
  }
  return reaches(id)
}
