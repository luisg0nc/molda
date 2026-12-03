// The one way these specs start the packaged app: a copy of `dist-package/linux-unpacked` in a temporary folder, with
// its resources read-only as they are in an AppImage's mount, and everything else as `e2e/launch.ts` has it: hidden,
// with a home, a config file and a profile in the temporary folder, and never with the real claude.
import { execFileSync } from 'node:child_process'
import { existsSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'
import { drawn, type Launched, type LaunchOptions, runEnv, tempFolder } from '../e2e/launch'

const UNPACKED = resolve(__dirname, '..', 'dist-package', 'linux-unpacked')

/** The copies of this test, each by where it is now. */
const copies = new Set<string>()

export interface Unpacked {
  /** The folder of the copy, which holds the program and `resources/`. */
  readonly dir: string
  readonly resources: string
  /** Starts the program of this copy. */
  launch(opts?: LaunchOptions): Promise<Launched>
  /** Moves the whole copy to another folder, as the next mount of an AppImage is another. */
  move(): void
}

/** A copy of the unpacked package whose `resources/` nothing may write in. */
export function unpacked(): Unpacked {
  if (!existsSync(join(UNPACKED, 'molda'))) throw new Error('there is no packaged app in host/dist-package: run pnpm package')
  let dir = join(tempFolder('packaged'), 'app')
  execFileSync('cp', ['-a', UNPACKED, dir])
  execFileSync('chmod', ['-R', 'a-w', join(dir, 'resources')])
  copies.add(dir)
  return {
    get dir() {
      return dir
    },
    get resources() {
      return join(dir, 'resources')
    },
    async launch(opts = {}) {
      const home = tempFolder('home')
      const config = opts.config ?? join(tempFolder('config'), 'config.json')
      const app = await electron.launch({ executablePath: join(dir, 'molda'), args: [], cwd: home, env: runEnv(opts, home, config) })
      return { app, page: await drawn(app), config, home }
    },
    move() {
      const to = join(tempFolder('moved'), 'app')
      renameSync(dir, to)
      copies.delete(dir)
      copies.add(to)
      dir = to
    }
  }
}

/**
 * Lets the copies of this test be written in and removes them: each is a few hundred megabytes, and a read-only folder
 * would stop the removal of the run's temporary folders.
 */
export function discard(): void {
  for (const dir of copies) {
    execFileSync('chmod', ['-R', 'u+w', dir])
    execFileSync('rm', ['-rf', '--', dir])
  }
  copies.clear()
}
