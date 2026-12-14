import { describe, expect, test } from 'vitest'
import { type GoingOn, mayOpenOver } from './openAsk'

const solve: GoingOn = { projectId: 'p1', item: 'solve', number: 3, toolkit: 'flow', progress: { line: 'solving', fraction: 0.5, since: '' } }
const mesh: GoingOn = { projectId: 'p2', item: 'mesh', number: 1, toolkit: 'part' }

/** The deps, with what they were asked and did. */
function deps(goingOn: GoingOn[], contained: string[], answer: () => Promise<boolean>) {
  const done: string[] = []
  return {
    done,
    deps: {
      goingOnWith: (projectId: string) => (done.push(`listed for ${projectId}`), goingOn),
      reaches: (toolkit: string) => contained.includes(toolkit),
      ask: async (question: { label: string; accept: string; cancel: string }) => {
        done.push(`asked ${question.label} [${question.accept} / ${question.cancel}]`)
        return answer()
      },
      cancel: (projectId: string, item: string) => void done.push(`cancelled ${item} in ${projectId}`)
    }
  }
}

describe('before another project opens while a long build goes on', () => {
  test('nothing is asked where no such build reaches an engine in a container', async () => {
    const { done, deps: d } = deps([solve, mesh], [], async () => false)
    await expect(mayOpenOver('p9', d)).resolves.toBe(true)
    expect(done).toEqual(['listed for p9'])
  })

  test("a yes ends those that reach one, and only those, with no record; the open goes on", async () => {
    const { done, deps: d } = deps([solve, mesh], ['flow'], async () => true)
    await expect(mayOpenOver('p9', d)).resolves.toBe(true)
    expect(done).toEqual(['listed for p9', 'asked solve is still building (solving, 50%). Open and lose it? [Open / Keep building]', 'cancelled solve in p1'])
  })

  test('a no, Keep building, opens nothing and ends nothing', async () => {
    const { done, deps: d } = deps([solve], ['flow'], async () => false)
    await expect(mayOpenOver('p9', d)).resolves.toBe(false)
    expect(done.filter((line) => line.startsWith('cancelled'))).toEqual([])
  })

  test('a window that cannot ask or answer is a no', async () => {
    const { done, deps: d } = deps([solve], ['flow'], () => Promise.reject(new Error('there is no window')))
    await expect(mayOpenOver('p9', d)).resolves.toBe(false)
    expect(done.filter((line) => line.startsWith('cancelled'))).toEqual([])
  })

  test('a build that has ended meanwhile does not stop the others from ending', async () => {
    const { done, deps: d } = deps([solve, { ...mesh, toolkit: 'flow' }], ['flow'], async () => true)
    d.cancel = (projectId, item) => {
      if (item === 'solve') throw new Error('No build of solve is running.')
      done.push(`cancelled ${item} in ${projectId}`)
    }
    await expect(mayOpenOver('p9', d)).resolves.toBe(true)
    expect(done.at(-1)).toBe('cancelled mesh in p2')
  })
})
