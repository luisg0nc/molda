import { describe, expect, test } from 'vitest'
import { asker, asking, buildMark, inBuild, unmarked } from './asker'

describe("a build's mark", () => {
  const lamp = { id: 'p1', dir: '/projects/lamp' }

  test("is the build's project, past an await and a timer, and none outside a build", async () => {
    expect(buildMark()).toBeNull()
    const seen = await inBuild(lamp, async () => {
      await Promise.resolve()
      const later = await new Promise<unknown>((resolve) => setTimeout(() => resolve(buildMark()?.project), 0))
      return [buildMark()?.project, later]
    })
    expect(seen).toEqual([lamp, lamp])
    expect(buildMark()).toBeNull()
  })

  test("is apart from who asks: a build's run is nobody's call, and a call within it keeps the build's project", async () => {
    await inBuild(lamp, async () => {
      expect(asker()).toBeNull()
      await asking({ by: 'agent' }, () => expect(buildMark()?.project).toEqual(lamp))
      unmarked(() => expect(buildMark()?.project).toEqual(lamp))
    })
  })

  test('notes a refusal of what was asked of its project, for the build to be judged by', async () => {
    const mark = await inBuild(lamp, async () => {
      buildMark()!.refused = 'no project "p1" is open'
      return buildMark()
    })
    expect(mark).toEqual({ project: lamp, refused: 'no project "p1" is open' })
  })
})
