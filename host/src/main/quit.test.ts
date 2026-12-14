import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEACTIVATE_TIMEOUT_MS } from './toolkits/loader'
import { askBeforeQuit, leaveAnswer, leaveOnce, openAnswer, QUIT_LIMIT_MS, quitGate } from './quit'
import { NoAnswer, NotHeard } from './window'

/** What a quit ends, each part ending when the test says. */
function running() {
  const said: string[] = []
  const ends: Record<string, () => void> = {}
  const part = (name: string): Promise<void> => (said.push(name), new Promise<void>((resolve) => (ends[name] = resolve)))
  const parts = {
    sessions: { busy: true, stopAll: () => part('sessions') },
    toolkits: { leaving: true, deactivateAll: () => part('toolkits') },
    engines: { busy: true, disposeAll: () => part('engines') }
  }
  return { said, ends, parts }
}

const turn = (): Promise<unknown> => new Promise((resolve) => setImmediate(resolve))

describe('the order of a quit', () => {
  it('ends the sessions, then deactivates the toolkits, then ends their engines, each after the one before', async () => {
    const { said, ends, parts } = running()
    const wait = leaveOnce(() => parts)()!
    let left = false
    void wait.then(() => (left = true))
    await turn()
    expect(said).toEqual(['sessions'])
    ends.sessions()
    await turn()
    expect(said).toEqual(['sessions', 'toolkits'])
    ends.toolkits()
    await turn()
    expect(said).toEqual(['sessions', 'toolkits', 'engines'])
    expect(left).toBe(false)
    ends.engines()
    await turn()
    expect(left).toBe(true)
  })

  it('does not let one that fails keep the next from being ended', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { said, parts } = running()
    parts.sessions.stopAll = () => Promise.reject(new Error('no'))
    parts.toolkits.deactivateAll = () => Promise.reject(new Error('no'))
    parts.engines.disposeAll = async () => void said.push('engines')
    await leaveOnce(() => parts)()
    expect(said).toEqual(['engines'])
    expect(logged.mock.calls).toEqual([[new Error('no')], [new Error('no')]])
    logged.mockRestore()
  })

  it('looks at the engines once the toolkits have gone: those they ended need no waiting for', async () => {
    const { said, parts } = running()
    parts.sessions.busy = false
    parts.toolkits.deactivateAll = async () => void (parts.engines.busy = false)
    await leaveOnce(() => parts)()
    expect(said).toEqual([])
  })

  it('waits for nothing when nothing runs, and starts the leaving once however often the app is asked to quit', async () => {
    const idle = running()
    idle.parts.sessions.busy = idle.parts.toolkits.leaving = idle.parts.engines.busy = false
    expect(leaveOnce(() => idle.parts)()).toBeNull()
    // A start that failed early has no sessions.
    expect(leaveOnce(() => ({ ...idle.parts, sessions: undefined }))()).toBeNull()
    const { said, parts } = running()
    const leave = leaveOnce(() => parts)
    expect(leave()).toBe(leave())
    await turn()
    expect(said).toEqual(['sessions'])
  })

  it('has longer than a deactivate has, with the time the sessions and engines take', () => {
    expect(QUIT_LIMIT_MS).toBeGreaterThanOrEqual(DEACTIVATE_TIMEOUT_MS + 5000)
  })

  // `index.ts` cannot be imported here, so it is read.
  it('is the one main quits by', () => {
    const main = readFileSync(join(__dirname, 'index.ts'), 'utf8')
    expect(main).toContain('const quitWaits = quitGate(QUIT_LIMIT_MS)')
    // The jobs' signals abort first, and the quit waits for those that are ending.
    expect(main).toMatch(/jobs\.close\(\)\n.*\n  const wait = quitWaits\(\[leave\(\), jobs\.ending\(\), configWriting\(\), marksWriting\(\), briefWriting\(\), exportsWriting\(\), builds\?\.writing\(\) \?\? null\]\)/)
    expect(main).not.toContain('engines.disposeAll()')
  })
})

describe('quitGate', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** Whether a wait is over, as of the microtasks run so far. */
  const over = (wait: Promise<void>): (() => boolean) => {
    let done = false
    void wait.then(() => (done = true))
    return () => done
  }

  it('lets the quit through at once when nothing is being written', () => {
    const gate = quitGate(2000)
    expect(gate([null, null])).toBeNull()
    expect(gate([])).toBeNull()
  })

  it('waits for what is being written, and no longer than that takes', async () => {
    const gate = quitGate(2000)
    let written = (): void => {}
    const wait = gate([null, new Promise<void>((resolve) => (written = resolve))])!
    const done = over(wait)
    await vi.advanceTimersByTimeAsync(300)
    expect(done()).toBe(false)
    written()
    await vi.advanceTimersByTimeAsync(0)
    expect(done()).toBe(true)
    // Its timer is not left behind.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('waits for all of it, and takes a write that failed as one that is over', async () => {
    const gate = quitGate(2000)
    let written = (): void => {}
    const done = over(gate([Promise.reject(new Error('disk full')), new Promise<void>((resolve) => (written = resolve))])!)
    await vi.advanceTimersByTimeAsync(100)
    expect(done()).toBe(false)
    written()
    await vi.advanceTimersByTimeAsync(0)
    expect(done()).toBe(true)
  })

  it('gives a write that never ends its time once, and then lets every quit through: the app can always be quit', async () => {
    const gate = quitGate(2000)
    const stuck = new Promise<void>(() => {})
    const done = over(gate([stuck])!)
    await vi.advanceTimersByTimeAsync(1999)
    expect(done()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done()).toBe(true)
    // The quit that follows finds the same write still under way.
    expect(gate([stuck])).toBeNull()
    expect(gate([stuck, stuck])).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('has waited once also when the writes ended in time: a later quit is not held for others', async () => {
    const gate = quitGate(2000)
    await gate([Promise.resolve()])
    expect(gate([new Promise<void>(() => {})])).toBeNull()
  })
})

describe('askBeforeQuit', () => {
  const question = { label: 'solve is still building. Quit and lose it?', lines: [], accept: 'Quit', cancel: 'Keep building' }

  function asker(lost: boolean) {
    const asked: unknown[] = []
    const answers: Array<(yes: boolean) => void> = []
    let failing = false
    const mayQuit = askBeforeQuit({
      question: () => (lost ? question : null),
      ask: (q) => {
        asked.push(q)
        if (failing) return Promise.reject(new Error('the window did not answer'))
        return new Promise<boolean>((resolve) => answers.push(resolve))
      }
    })
    return { mayQuit, asked, answers, fail: () => void (failing = true) }
  }

  it('asks nothing with no long build running', () => {
    const { mayQuit, asked } = asker(false)
    expect(mayQuit()).toBeNull()
    expect(asked).toEqual([])
  })

  it('a no keeps MOLDA open, and the next quit asks again', async () => {
    const { mayQuit, asked, answers } = asker(true)
    const first = mayQuit()
    expect(asked).toEqual([question])
    answers[0](false)
    await expect(first).resolves.toBe(false)
    const second = mayQuit()
    expect(second).not.toBeNull()
    expect(asked).toHaveLength(2)
  })

  it('a yes quits, and the quit that follows it is let through unasked', async () => {
    const { mayQuit, asked, answers } = asker(true)
    const first = mayQuit()
    answers[0](true)
    await expect(first).resolves.toBe(true)
    expect(mayQuit()).toBeNull()
    expect(asked).toHaveLength(1)
  })

  it('one question at a time: a quit while it is open waits for the same answer', async () => {
    const { mayQuit, asked, answers } = asker(true)
    const first = mayQuit()
    const second = mayQuit()
    expect(asked).toHaveLength(1)
    answers[0](false)
    await expect(Promise.all([first, second])).resolves.toEqual([false, false])
  })

  it('a question with no answer keeps MOLDA open', async () => {
    const { mayQuit, fail } = asker(true)
    fail()
    await expect(mayQuit()).resolves.toBe(false)
  })
})

describe('leaveAnswer', () => {
  it("is the person's answer", async () => {
    await expect(leaveAnswer(Promise.resolve(true))).resolves.toBe(true)
    await expect(leaveAnswer(Promise.resolve(false))).resolves.toBe(false)
  })

  it('goes on where the window could not take the question: there is no window to ask', async () => {
    await expect(leaveAnswer(Promise.reject(new NotHeard("the window's page does not respond")))).resolves.toBe(true)
  })

  it('is a no where the window took it and no answer came, or anything else went wrong', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(leaveAnswer(Promise.reject(new NoAnswer('the window did not answer in 300 s')))).resolves.toBe(false)
    await expect(leaveAnswer(Promise.reject(new Error('odd')))).resolves.toBe(false)
  })
})

describe('openAnswer', () => {
  it("is the person's answer", async () => {
    await expect(openAnswer(Promise.resolve(true))).resolves.toBe(true)
    await expect(openAnswer(Promise.resolve(false))).resolves.toBe(false)
  })

  it('is a no, Keep building, where the window could not take the question or answer it: nothing has to go', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(openAnswer(Promise.reject(new NotHeard('there is no window')))).resolves.toBe(false)
    await expect(openAnswer(Promise.reject(new NotHeard("the window's page does not respond")))).resolves.toBe(false)
    await expect(openAnswer(Promise.reject(new NoAnswer('no answer came')))).resolves.toBe(false)
    await expect(openAnswer(Promise.reject(new Error('broken')))).resolves.toBe(false)
  })
})
