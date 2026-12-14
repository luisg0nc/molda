import { ORIGIN } from '@molda/sdk'
import { describe, expect, test, vi } from 'vitest'
import type { ContentAnswer } from '../../shared/bridge'
import type { BuildState } from '../../shared/builds'
import type { ItemState } from '../../shared/items'
import type { SceneItem } from './content'
import { SceneFeed } from './feed'

const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...over
})
const content = (version: string): ContentAnswer => ({ ok: true, glb: `molda-project://p1/x.glb?v=${version}`, refs: { format: 1, nodes: {}, ranges: [] }, version })

function feed() {
  const asked: Array<{ id: string; answer(a: ContentAnswer): void; fail(e: Error): void }> = []
  let changed!: (m: { projectId: string; itemId: string }) => void
  const off = vi.fn()
  const pushed: SceneItem[][] = []
  const one = new SceneFeed(
    'p1',
    {
      content: (projectId, itemId) => {
        expect(projectId).toBe('p1')
        return new Promise<ContentAnswer>((answer, fail) => asked.push({ id: itemId, answer, fail }))
      },
      onChanged: (cb) => ((changed = cb), off)
    },
    (items) => void pushed.push(items)
  )
  const tick = () => new Promise((done) => setTimeout(done))
  const last = () => pushed.at(-1)!.map(({ id, content, problem }) => [id, content?.version ?? null, problem])
  return { one, asked, pushed, off, tick, last, change: (projectId: string, itemId: string) => changed({ projectId, itemId }) }
}

describe('what a scene is fed', () => {
  test("is each item at its frame, with what main says to draw of it; one that waits for the answer has neither content nor problem", async () => {
    const { one, asked, pushed, tick, last } = feed()
    const frame = { position: [60, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }
    one.set([item('todo', { frame }), item('box')])
    expect(pushed.at(-1)![0]).toEqual({ id: 'todo', toolkit: 'example', kind: 'note', frame, content: null, problem: undefined })
    asked[0].answer(content('1'))
    asked[1].answer({ ok: false, problem: 'the .glb is not a glTF binary' })
    await tick()
    expect(last()).toEqual([['todo', '1', undefined], ['box', null, 'the .glb is not a glTF binary']])
  })

  test('with `again` false, an item that only stands somewhere else is not asked for again, and a new one is', async () => {
    const { one, asked, tick, last } = feed()
    one.set([item('todo')])
    asked[0].answer(content('1'))
    await tick()
    const moved = { position: [5, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }
    one.set([item('todo', { frame: moved }), item('box')], false)
    // Only the new one was asked for, and the first one is drawn with the answer it has.
    expect(asked.map(({ id }) => id)).toEqual(['todo', 'box'])
    expect(last()).toEqual([['todo', '1', undefined], ['box', null, undefined]])
    one.set([item('todo', { frame: moved }), item('box')])
    expect(asked.map(({ id }) => id)).toEqual(['todo', 'box', 'todo', 'box'])
  })

  test('draws an item that is not placed at the origin, as its own page does', () => {
    const { one, pushed } = feed()
    one.set([item('lid', { frame: null })])
    expect(pushed.at(-1)![0].frame).toEqual(ORIGIN)
  })

  test('says of an item with nothing built that it is that, and of a fault that it is not', async () => {
    const { one, asked, pushed, tick } = feed()
    one.set([item('lid'), item('box')])
    asked[0].answer({ ok: false, problem: 'there is nothing to draw yet', empty: true })
    asked[1].answer({ ok: false, problem: 'the .glb is not there' })
    await tick()
    expect(pushed.at(-1)!.map((one) => one.empty)).toEqual([true, undefined])
  })

  test("hands on the space main says an item's .glb is in", async () => {
    const { one, asked, pushed, tick } = feed()
    one.set([item('todo')])
    asked[0].answer({ ...(content('1') as Extract<ContentAnswer, { ok: true }>), space: 'gltf' })
    await tick()
    expect(pushed.at(-1)![0].content).toMatchObject({ version: '1', space: 'gltf' })
  })

  test('hands on the number of the build main says a content is of', async () => {
    const { one, asked, pushed, tick } = feed()
    one.set([item('todo')])
    asked[0].answer({ ...(content('1') as Extract<ContentAnswer, { ok: true }>), build: 12 })
    await tick()
    expect(pushed.at(-1)![0].content).toMatchObject({ version: '1', build: 12 })
  })

  test("hands on a content's legend", async () => {
    const { one, asked, pushed, tick } = feed()
    const legend = { label: 'Height', unit: 'mm', min: 0, max: 42, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }
    one.set([item('todo')])
    asked[0].answer({ ...(content('1') as Extract<ContentAnswer, { ok: true }>), legend })
    await tick()
    expect(pushed.at(-1)![0].content).toMatchObject({ version: '1', legend })
  })

  test('says of content that a failed build left behind that it is stale, until a build is good again', async () => {
    const { one, asked, pushed, tick } = feed()
    const failed: BuildState = { item: 'box', status: 'failed', number: 12, seconds: 1, verdict: 'broke', stale: true }
    one.set([item('box'), item('todo')])
    asked[0].answer(content('1'))
    await tick()
    one.builds({ box: failed })
    expect(pushed.at(-1)!.map((i) => [i.id, i.content?.version ?? null, i.stale])).toEqual([['box', '1', 'stale (#12 failed)'], ['todo', null, undefined]])
    // Nothing is asked of main for it: what is drawn is the same.
    expect(asked).toHaveLength(2)
    one.builds({ box: { ...failed, status: 'ok', number: 13, stale: false } })
    expect(pushed.at(-1)![0].stale).toBeUndefined()
  })

  test('pushes nothing for a change of the builds that changes nothing it says', () => {
    const { one, pushed } = feed()
    one.set([item('box')])
    const count = pushed.length
    one.builds({ box: { item: 'box', status: 'building', number: 1, stale: false } })
    one.builds({ other: { item: 'other', status: 'failed', number: 1, stale: true } })
    expect(pushed).toHaveLength(count)
  })

  test('says why an item that is not ready draws nothing, and does not ask for it', () => {
    const { one, asked, last } = feed()
    one.set([item('todo', { state: 'toolkit-off', problem: 'Example is switched off in this project.' })])
    expect(last()).toEqual([['todo', null, 'Example is switched off in this project']])
    expect(asked).toEqual([])
  })

  test('asks again when the list is read again or an item changes, keeping what it had until the answer, and drops an older one', async () => {
    const { one, asked, tick, last, change } = feed()
    one.set([item('todo')])
    asked[0].answer(content('1'))
    await tick()
    one.set([item('todo')])
    expect(last()).toEqual([['todo', '1', undefined]])
    change('p1', 'todo')
    expect(asked).toHaveLength(3)
    asked[2].answer(content('3'))
    asked[1].answer(content('2'))
    await tick()
    expect(last()).toEqual([['todo', '3', undefined]])
  })

  test('takes no change of another project or of an item it does not show', () => {
    const { one, asked, change } = feed()
    one.set([item('todo')])
    change('p2', 'todo')
    change('p1', 'lid')
    expect(asked).toHaveLength(1)
  })

  test('says so when main cannot be asked', async () => {
    const { one, asked, tick, last } = feed()
    one.set([item('todo')])
    asked[0].fail(new Error("Error invoking remote method 'scene:content': Error: That project is not open."))
    await tick()
    expect(last()).toEqual([['todo', null, 'That project is not open']])
  })

  describe('with an alternate chosen', () => {
    const answer: ContentAnswer = {
      ...(content('1') as Extract<ContentAnswer, { ok: true }>),
      covers: true,
      build: 3,
      alternates: [
        { ok: true, name: 'flat', label: 'As printed', glb: 'molda-project://p1/flat.glb?v=f', version: 'f', space: 'gltf' },
        { ok: false, name: 'gone', label: 'Gone', problem: 'the .glb is not there' }
      ]
    }
    const fed = async (choice: Record<string, string>) => {
      const made = feed()
      made.one.show(choice)
      made.one.set([item('todo')])
      made.asked[0].answer(answer)
      await made.tick()
      return made
    }
    const drawn = (pushed: SceneItem[][]) => pushed.at(-1)![0]

    test('feeds that one, with no ref map, no covering, and its name and label, and the main one again after', async () => {
      const { one, pushed, asked } = await fed({ todo: 'flat' })
      expect(drawn(pushed).content).toStrictEqual({
        glb: 'molda-project://p1/flat.glb?v=f', refs: { format: 1, nodes: {}, ranges: [] }, version: 'f', space: 'gltf', build: 3,
        alternate: { name: 'flat', label: 'As printed' }
      })
      one.show({})
      expect(drawn(pushed).content).toMatchObject({ version: '1', covers: true })
      expect(drawn(pushed).content).not.toHaveProperty('alternate')
      // Main is not asked again for a change of the choice.
      expect(asked).toHaveLength(1)
    })

    test('says why one that cannot be drawn draws nothing', async () => {
      const { pushed } = await fed({ todo: 'gone' })
      expect(drawn(pushed)).toMatchObject({ content: null, problem: 'the alternate "Gone": the .glb is not there' })
    })

    test('feeds the main content for a name the answer has not, and with no choice', async () => {
      for (const choice of [{ todo: 'open' }, { box: 'flat' }, {} as Record<string, string>]) {
        const { pushed } = await fed(choice)
        expect(drawn(pushed).content).toMatchObject({ version: '1' })
      }
    })
  })

  test('forgets an item that leaves, and once disposed pushes nothing more', async () => {
    const { one, asked, pushed, off, tick, change } = feed()
    one.set([item('todo')])
    one.set([])
    asked[0].answer(content('1'))
    await tick()
    expect(pushed.at(-1)).toEqual([])
    one.set([item('box')])
    one.dispose()
    const count = pushed.length
    asked[1].answer(content('1'))
    change('p1', 'box')
    await tick()
    expect(pushed).toHaveLength(count)
    expect(off).toHaveBeenCalled()
  })
})
