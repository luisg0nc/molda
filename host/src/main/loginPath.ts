import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { APP_TITLE, envName } from '../shared/app'

const MARK = `__${envName('PATH')}__`
/** How long the login shell has to answer before it is killed. */
export const SHELL_TIMEOUT_MS = 5000

/**
 * Where the tools MOLDA starts are usually found, though a start from a desktop entry, or from Finder, may not have
 * them on its PATH. A Mac's Homebrew has a folder of its own.
 */
export function fallbackDirs(home: string, platform: NodeJS.Platform = process.platform): string[] {
  const homebrew = platform === 'darwin' ? ['/opt/homebrew/bin'] : []
  return [join(home, '.local', 'bin'), '/usr/local/bin', ...homebrew, join(home, '.claude', 'local')]
}

/**
 * The shell's entries first, then those of the current PATH it lacks, then those of the fallbacks it still lacks
 * and that exist. No entry comes twice, and none is empty or relative.
 */
export function mergedPath(
  fromShell: string | null,
  current: string,
  home: string,
  exists: (dir: string) => boolean,
  platform: NodeJS.Platform = process.platform
): string {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (dir: string, needExist: boolean): void => {
    if (dir === '' || !isAbsolute(dir) || seen.has(dir) || (needExist && !exists(dir))) return
    seen.add(dir)
    out.push(dir)
  }
  for (const dir of (fromShell ?? '').split(delimiter)) add(dir, false)
  for (const dir of current.split(delimiter)) add(dir, false)
  for (const dir of fallbackDirs(home, platform)) add(dir, true)
  return out.join(delimiter)
}

/** What lies between the markers of the shell's output (its rc files may print), or null. */
export function pathBetweenMarkers(output: string): string | null {
  const start = output.indexOf(MARK)
  if (start < 0) return null
  const end = output.indexOf(MARK, start + MARK.length)
  return end < 0 ? null : output.slice(start + MARK.length, end)
}

/** Asks the login shell for its PATH: null when it fails, says nothing useful or is not back in time. */
export function shellPath(shell: string, timeoutMs = SHELL_TIMEOUT_MS): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    let done = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (value: string | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    const child = spawn(shell, ['-ilc', `printf "\\n${MARK}%s${MARK}\\n" "$PATH"`], { stdio: ['ignore', 'pipe', 'ignore'] })
    timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(null)
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
    child.on('error', () => finish(null))
    child.on('close', () => finish(pathBetweenMarkers(out)))
  })
}

/**
 * Outside a test: sets `env.PATH` to the login shell's, with the fallbacks. A start from a launcher's desktop entry
 * has the session's PATH, in which `claude` need not be. Everything MOLDA starts takes its environment from
 * `process.env`. Under test the PATH is left as the run gave it, but where the run asks for this too, to see what a
 * start with a bare PATH finds.
 */
export async function applyLoginPath(env: NodeJS.ProcessEnv = process.env, timeoutMs = SHELL_TIMEOUT_MS): Promise<void> {
  if (env[envName('TEST')] === '1' && env[envName('TEST_LOGIN_PATH')] !== '1') return
  const shell = env.SHELL || '/bin/sh'
  const found = await shellPath(shell, timeoutMs)
  if (found === null) console.error(`${APP_TITLE}: the login shell ${shell} gave no PATH; using the usual folders only`)
  env.PATH = mergedPath(found, env.PATH ?? '', homedir(), existsSync)
}
