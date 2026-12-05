// What the tests read of a process, on Linux and on macOS, which has no /proc: `ps` for both, and for the folder a
// process works in, which `ps` does not say, Linux's /proc and `lsof` elsewhere. For tests only.

import { execFileSync } from 'node:child_process'
import { readlinkSync } from 'node:fs'

/** One column of `ps` for one process, never cut to a width. It throws for a process that is not there. */
const ps = (pid: number, column: string): string => execFileSync('ps', ['-ww', '-o', `${column}=`, '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** The command line of a process, its arguments joined by spaces, as every user of the machine can read it. */
export const commandLine = (pid: number): string => ps(pid, 'command')

/** The process group a process is in. */
export const groupOf = (pid: number): number => Number(ps(pid, 'pgid'))

/** The folder a process works in, by its real path. */
export function workingFolder(pid: number): string {
  if (process.platform === 'linux') return readlinkSync(`/proc/${pid}/cwd`)
  const said = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const name = said.split('\n').find((line) => line.startsWith('n'))
  if (!name) throw new Error(`no working folder for ${pid}`)
  return name.slice(1)
}

/** Whether a process runs. One that has ended and waits to be reaped is not running. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return !ps(pid, 'stat').startsWith('Z')
  } catch {
    return false
  }
}
