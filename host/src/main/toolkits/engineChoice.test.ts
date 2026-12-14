import { describe, expect, test } from 'vitest'
import type { RuntimeState } from './engine'
import { type EngineChoiceDeps, engineChoice, reachesContainer } from './engineChoice'

const REF = `ghcr.io/someone/kit-engine@sha256:${'a'.repeat(64)}`

function deps(more: Partial<EngineChoiceDeps> = {}) {
  const done: string[] = []
  const chosen = new Map<string, 'container'>()
  const base: EngineChoiceDeps = {
    offer: (id) => (id === 'kit' ? { ref: REF, network: false, megabytes: 1200 } : null),
    where: (id) => (chosen.get(id) ?? 'native'),
    runtime: async (): Promise<RuntimeState> => ({ found: true, kind: 'podman', version: '5.2.0', usable: true }),
    save: async (id, where) => {
      done.push(`save ${id} ${where}`)
      if (where === 'container') chosen.set(id, where)
      else chosen.delete(id)
    },
    endEngines: async (id) => void done.push(`end ${id}`),
    check: async (id) => void done.push(`check ${id}`),
    building: () => [],
    stopBuilds: (id) => void done.push(`stop ${id}`),
    changed: () => void done.push('changed'),
    name: (id) => (id === 'kit' ? 'Kit' : id),
    ...more
  }
  return { deps: base, done }
}

describe('what the room is told of where an engine runs', () => {
  test('a toolkit that offers a container: where it runs, the runtime found and the size of its image', async () => {
    const { deps: d } = deps()
    expect(await engineChoice(d).state('kit')).toEqual({ offers: true, where: 'native', runtime: 'podman', megabytes: 1200 })
  })

  test('with no runtime, none; one that offers no container for this computer offers nothing, and no runtime is asked', async () => {
    let asked = 0
    const { deps: d } = deps({ runtime: async () => (asked++, { found: false }) })
    expect(await engineChoice(d).state('kit')).toEqual({ offers: true, where: 'native', runtime: null, megabytes: 1200 })
    expect(await engineChoice(d).state('other')).toEqual({ offers: false, where: 'native', runtime: null })
    expect(asked).toBe(1)
  })
})

describe('the person chooses where an engine runs', () => {
  test('to a container: kept, its engines end, its checks run again, and nothing starts', async () => {
    const { deps: d, done } = deps()
    expect(await engineChoice(d).set('kit', 'container')).toEqual({ ok: true })
    expect(done).toEqual(['save kit container', 'end kit', 'changed', 'check kit'])
  })

  test('back to this computer the same way, and the same choice again does nothing', async () => {
    const { deps: d, done } = deps()
    const choice = engineChoice(d)
    await choice.set('kit', 'container')
    done.length = 0
    expect(await choice.set('kit', 'container')).toEqual({ ok: true })
    expect(done).toEqual([])
    await choice.set('kit', 'native')
    expect(done).toEqual(['save kit native', 'end kit', 'changed', 'check kit'])
  })

  test('with no runtime, a container is refused in words, and nothing changes', async () => {
    const { deps: d, done } = deps({ runtime: async () => ({ found: false }) })
    expect(await engineChoice(d).set('kit', 'container')).toEqual({ ok: false, problem: 'No Docker or Podman was found on this computer. Install one to run the engine of Kit in a container.' })
    expect(done).toEqual([])
  })

  test('a toolkit that offers no container for this computer is refused, and a way that is no way', async () => {
    const { deps: d, done } = deps()
    expect(await engineChoice(d).set('other', 'container')).toMatchObject({ ok: false, problem: expect.stringMatching(/offers no container/) })
    expect(await engineChoice(d).set('kit', 'elsewhere' as never)).toMatchObject({ ok: false })
    expect(done).toEqual([])
  })

  test('while a build of it runs, it is refused unless the person said yes to stopping it; with the yes the builds stop first', async () => {
    const { deps: d, done } = deps({ building: (id) => (id === 'kit' ? ['solve'] : []) })
    const choice = engineChoice(d)
    expect(await choice.set('kit', 'container')).toEqual({ ok: false, building: ['solve'], problem: 'solve is building with Kit. Changing where its engine runs stops that build.' })
    expect(done).toEqual([])
    expect(await choice.set('kit', 'container', { stopBuilds: true })).toEqual({ ok: true })
    expect(done).toEqual(['stop kit', 'save kit container', 'end kit', 'changed', 'check kit'])
  })
})

describe('whether a toolkit reaches an engine in a container', () => {
  const dependsOn: Record<string, string[]> = { flow: ['part'], check: ['part'], part: [], loop: ['loop'] }
  const reach = (id: string, contained: string[]): boolean =>
    reachesContainer(id, (one) => dependsOn[one] ?? [], (one) => contained.includes(one))

  test('its own engine, or one of a toolkit it uses through host.use, all the way down; none in a circle', () => {
    expect(reach('flow', ['flow'])).toBe(true)
    expect(reach('flow', ['part'])).toBe(true)
    expect(reach('part', ['flow'])).toBe(false)
    expect(reach('check', [])).toBe(false)
    expect(reach('loop', [])).toBe(false)
  })
})
