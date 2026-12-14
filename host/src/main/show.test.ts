import type { BuildRecord } from '@molda/sdk'
import { describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../shared/items'
import type { ProjectInfo } from '../shared/project'
import { buildProblems, resolveShow, type ShowDeps } from './show'

const project: ProjectInfo = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }

const todo = {
  id: 'todo', toolkit: 'example', kind: 'note', kindName: 'Note', state: 'ready', frame: { position: [0, 0, 0], rotation: [0, 0, 0] },
  views: [{ id: 'text', name: 'Text' }, { id: 'scene', name: '3D' }]
} as unknown as ItemState

const record = (problems: unknown[], number = 3): BuildRecord => ({ item: 'todo', number, status: 'ok', problems }) as unknown as BuildRecord

function deps(problems: unknown[] = [], over: { items?: ItemState[] } = {}): ShowDeps {
  const records = [record(problems), record([{ message: 'older' }], 2)]
  return {
    items: { list: vi.fn(async () => over.items ?? [todo]), knows: vi.fn(async (_p: ProjectInfo, ref: string) => ref !== 'todo/nothing') },
    builds: { latest: vi.fn((item: string, most = 1) => (item === 'todo' ? records.slice(0, most) : [])) },
    jobs: { last: vi.fn(() => []) }
  } as unknown as ShowDeps
}

describe('resolveShow', () => {
  test('an item alone is shown, to be framed or selected as its first view has it', async () => {
    expect(await resolveShow(deps(), project, { view: 'todo' })).toEqual({ request: { view: 'todo', ref: null, how: 'select' } })
    expect(await resolveShow(deps(), project, { view: 'assembly', ref: 'todo/title' })).toEqual({ request: { view: 'assembly', ref: 'todo/title', how: 'frame' } })
  })

  test('a ref of an item that is not placed is not framed in the Assembly, and is shown in its own views', async () => {
    const items = [{ ...todo, frame: null }]
    expect(await resolveShow(deps([], { items }), project, { view: 'assembly', ref: 'todo/title' })).toEqual({
      refusal: 'todo is not placed in the Assembly yet: place it with mcp__molda__item_place, or show todo/scene.'
    })
    expect(await resolveShow(deps([], { items }), project, { view: 'todo/scene', ref: 'todo/title' })).toMatchObject({ request: { view: 'todo/scene' } })
    expect(await resolveShow(deps([], { items }), project, { view: 'assembly' })).toMatchObject({ request: { view: 'assembly' } })
  })

  test('a ref of an item whose kind draws nothing is not framed in the Assembly, and says so', async () => {
    const items = [{ ...todo, frame: null, drawsNothing: true as const }]
    expect(await resolveShow(deps([], { items }), project, { view: 'assembly', ref: 'todo/title' })).toEqual({
      refusal: 'todo draws nothing, so it is not in the Assembly: show todo instead.'
    })
  })

  test('of one that stands on an item that is not placed, it is that item to place', async () => {
    const items = [
      { ...todo, frame: null, placedWith: 'mid' },
      { ...todo, id: 'mid', frame: null, placedWith: 'base' },
      { ...todo, id: 'base', frame: null, placedWith: null }
    ]
    expect(await resolveShow(deps([], { items }), project, { view: 'assembly', ref: 'todo/title' })).toEqual({
      refusal: 'base is not placed in the Assembly yet: place it with mcp__molda__item_place, or show todo/scene.'
    })
  })

  test('a problem with a place goes to its view, with its data', async () => {
    const problems = [{ message: 'thin', at: { view: 'todo/text', data: { line: 2 } } }]
    expect(await resolveShow(deps(problems), project, { view: 'todo', problem: 1 })).toEqual({
      request: { view: 'todo/text', ref: null, how: 'select', at: { data: { line: 2 } } },
      of: 'problem 1 of todo #3'
    })
  })

  test('a problem with a ref alone is shown as any ref is', async () => {
    const problems = [{ message: 'thin', ref: 'todo/title' }]
    expect(await resolveShow(deps(problems), project, { view: 'todo/text', problem: 1 })).toEqual({ request: { view: 'todo/text', ref: 'todo/title', how: 'select' } })
  })

  test.each([
    [{ view: 'nowhere' }, 'There is no item "nowhere". The items are todo.'],
    [{ view: 'todo/other' }, 'todo has no view "other". Its views are text, scene.'],
    [{ view: 'todo', ref: 'todo/nothing' }, "todo/nothing is not one of todo's."],
    [{ view: 'todo', ref: 'todo/a b' }, 'is not a ref'],
    [{ view: 'todo', problem: 9 }, 'todo #3, its latest build, has no problem 9: it has 1.'],
    [{ view: 'map', problem: 1 }, "A problem is one of an item's builds: name the item, or a view of it."],
    [{ view: 'todo', ref: 'todo/title', problem: 1 }, 'Give a ref or a problem, not both.']
  ])('refuses %j in words', async (asked, words) => {
    const answer = await resolveShow(deps([{ message: 'thin', ref: 'todo/title' }]), project, asked)
    expect('refusal' in answer && answer.refusal).toContain(words)
  })

  describe("a problem asked of one build, as a list of that build's would ask", () => {
    const problems = [{ message: 'thin', ref: 'todo/title' }]
    const shown = { request: { view: 'todo', ref: 'todo/title', how: 'select' } }

    test("is shown while that build is the item's latest, and refused once a newer one is recorded", async () => {
      expect(await resolveShow(deps(problems), project, { view: 'todo', problem: 1, build: 3 })).toEqual(shown)
      expect(await resolveShow(deps(problems), project, { view: 'todo', problem: 1, build: 2 })).toEqual({ refusal: 'todo has a newer build, #3.' })
    })

    test('is refused for a build there is no record of, which none is newer than', async () => {
      expect(await resolveShow(deps(problems), project, { view: 'todo', problem: 1, build: 9 })).toEqual({ refusal: 'todo has no build #9.' })
    })

    // The latest is the build whose problems the app's own lines number: the last recorded, however it ended.
    test('counts a failed build as the latest', async () => {
      const failed = { ...record([{ message: 'did not run', ref: 'todo/title' }], 4), status: 'failed' } as BuildRecord
      const of = { ...deps(), builds: { latest: () => [failed] } } as ShowDeps
      expect(await resolveShow(of, project, { view: 'todo', problem: 1, build: 4 })).toEqual(shown)
      expect(await resolveShow(of, project, { view: 'todo', problem: 1, build: 3 })).toEqual({ refusal: 'todo has a newer build, #4.' })
    })

    test('says nothing of a show with no problem, which goes as it would without it', async () => {
      expect(await resolveShow(deps(problems), project, { view: 'todo', ref: 'todo/title', build: 2 })).toEqual(shown)
      expect(await resolveShow(deps(problems), project, { view: 'todo', build: 9 })).toEqual({ request: { view: 'todo', ref: null, how: 'select' } })
    })
  })

  test('refuses an item that is not ready', async () => {
    const stopped = { ...todo, state: 'off', problem: 'Example is off in this project', views: [] } as unknown as ItemState
    expect(await resolveShow(deps([], { items: [stopped] }), project, { view: 'todo/text' })).toEqual({
      refusal: 'todo/text cannot be shown: Example is off in this project'
    })
  })
})

describe('buildProblems', () => {
  test("are one build's, in the order its record holds them, which is how the host numbers them", () => {
    expect(buildProblems(deps([{ message: 'a' }, { message: 'b' }]).builds, 'todo', 3)).toEqual([{ message: 'a' }, { message: 'b' }])
    expect(buildProblems(deps().builds, 'todo', 2)).toEqual([{ message: 'older' }])
  })

  test('keep their places where an entry of a record cannot be read', () => {
    expect(buildProblems(deps([null, { message: 'b' }]).builds, 'todo', 3)).toEqual([{ message: 'This problem cannot be read.' }, { message: 'b' }])
  })

  test('of a build that is not recorded are refused, in words', () => {
    expect(() => buildProblems(deps().builds, 'todo', 9)).toThrow('todo has no build #9.')
    expect(() => buildProblems(deps().builds, 'nowhere', 1)).toThrow('nowhere has no build #1.')
  })
})
