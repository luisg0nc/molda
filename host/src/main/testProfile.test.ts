import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { makeTestProfile } from './testProfile'

// Under test Electron's profile is a folder of the run in the temporary folder, never MOLDA's own folders.

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A pid that was a process and is one no more. */
function deadPid(): number {
  const done = spawnSync('sh', ['-c', 'echo $$'], { encoding: 'utf8' })
  return Number(done.stdout.trim())
}

/** A temporary folder of this case, by its real path. */
function temporary(): string {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda profiles-')))
  made.push(temp)
  return temp
}

describe('the profile of a test run', () => {
  it('is a new folder of this process in the temporary folder, not under the home', () => {
    const temp = temporary()
    const profile = makeTestProfile(temp)
    // With a space in its name, as MOLDA's folders have on a Mac, under "Application Support".
    expect(profile.startsWith(join(temp, `molda test-${process.pid}-`))).toBe(true)
    expect(existsSync(profile)).toBe(true)
    expect(profile.startsWith(join(homedir(), '.config'))).toBe(false)
    expect(makeTestProfile(temp)).not.toBe(profile)
  })

  it('is by its real path where the temporary folder is behind a link', () => {
    const temp = temporary()
    mkdirSync(join(temp, 'real'))
    symlinkSync(join(temp, 'real'), join(temp, 'linked'))
    expect(makeTestProfile(join(temp, 'linked')).startsWith(join(temp, 'real', 'molda test-'))).toBe(true)
  })

  it('clears away those of runs whose process is gone, and nothing else', () => {
    const temp = temporary()
    const dead = join(temp, `molda test-${deadPid()}-abc123`)
    mkdirSync(join(dead, 'Cache'), { recursive: true })
    writeFileSync(join(dead, 'Cache', 'data'), 'x')
    // A run still going (this very process stands for one), and what is no profile of MOLDA's.
    const alive = join(temp, `molda test-${process.ppid}-def456`)
    mkdirSync(alive)
    for (const other of ['molda test-', 'molda test-x-1', 'molda e2e quit-1', 'something']) mkdirSync(join(temp, other))
    const profile = makeTestProfile(temp)
    expect(readdirSync(temp).sort()).toEqual([profile.slice(temp.length + 1), 'something', 'molda e2e quit-1', 'molda test-', `molda test-${process.ppid}-def456`, 'molda test-x-1'].sort())
  })
})
