import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { APP } from '../shared/app'

// Under test (`MOLDA_TEST=1`) Electron keeps nothing of its own under the person's home: its profile (data,
// cache, crash dumps) is a folder of the run in the temporary folder. Without it every test launch would write
// into MOLDA's own data and cache folders (`paths.ts`).

// With a space in it, as MOLDA's folders have on a Mac ("Application Support"): every run's paths are held to one.
const PREFIX = `${APP.name} test-`
const NAMED = new RegExp(`^${PREFIX}(\\d+)-`)

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Makes the profile folder of this run, `<tmp>/molda test-<pid>-<random>`, and clears away those of runs whose
 * process is gone (one that was killed removed nothing). Returns the folder, by its real path: macOS's temporary
 * folder is behind a link.
 */
export function makeTestProfile(under = tmpdir()): string {
  const temp = realpathSync(under)
  for (const name of readdirSync(temp)) {
    const pid = Number(NAMED.exec(name)?.[1])
    if (pid > 0 && pid !== process.pid && !alive(pid)) rmSync(join(temp, name), { recursive: true, force: true })
  }
  return mkdtempSync(join(temp, `${PREFIX}${process.pid}-`))
}

/**
 * Removes the profile once this process has gone: Chromium's own processes write there until they end, so a
 * removal made while quitting leaves what they write after it. A small shell waits for the process, and then
 * removes the folder; nothing is waited for here.
 */
export function removeTestProfileAfterExit(profile: string): void {
  if (!NAMED.test(profile.slice(profile.lastIndexOf('/') + 1))) return
  try {
    const script = 'while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; sleep 0.3; rm -rf -- "$2"'
    spawn('sh', ['-c', script, 'sh', String(process.pid), profile], { detached: true, stdio: 'ignore' }).unref()
  } catch {
    // The next test run clears it away (`makeTestProfile`).
  }
}
