import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { alive, commandLine, groupOf, workingFolder } from './processes'

const started: ChildProcess[] = []
afterEach(() => {
  for (const child of started.splice(0)) child.kill('SIGKILL')
})

/** A process that stays until it is killed, in a group of its own, with a long word at the end of its command line. */
const MARK = `mark-${'x'.repeat(400)}-end`
async function sleeper(cwd: string): Promise<number> {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', MARK], { cwd, detached: true, stdio: 'ignore', env: { ...process.env, NOT_ON_THE_LINE: 'kept-in-the-environment' } })
  started.push(child)
  await once(child, 'spawn')
  return child.pid!
}

describe('what a test reads of a process', () => {
  const cwd = realpathSync(tmpdir())

  test('its command line, whole, and nothing of its environment', async () => {
    const pid = await sleeper(cwd)
    await vi.waitFor(() => expect(commandLine(pid)).toContain(MARK))
    expect(commandLine(pid)).not.toContain('kept-in-the-environment')
  })

  test('its group and the folder it works in', async () => {
    const pid = await sleeper(cwd)
    expect(groupOf(pid)).toBe(pid)
    await vi.waitFor(() => expect(workingFolder(pid)).toBe(cwd))
  })

  test('whether it runs: one that has ended does not, waited for or not', async () => {
    const pid = await sleeper(cwd)
    expect(alive(pid)).toBe(true)
    // Killed and looked at before the event loop turns: nothing has waited for it yet, so it is there to be reaped.
    process.kill(pid, 'SIGKILL')
    const until = Date.now() + 5000
    while (alive(pid) && Date.now() < until) {
      // Nothing: a wait would let it be reaped.
    }
    expect(() => process.kill(pid, 0)).not.toThrow()
    expect(alive(pid)).toBe(false)
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow())
    expect(alive(pid)).toBe(false)
  })

  test('of a process that is not there, nothing is made up', async () => {
    const pid = await sleeper(cwd)
    const child = started.pop()!
    child.kill('SIGKILL')
    await once(child, 'exit')
    expect(() => commandLine(pid)).toThrow()
    expect(() => groupOf(pid)).toThrow()
    expect(() => workingFolder(pid)).toThrow()
  })
})
