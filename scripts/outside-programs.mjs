// What the packaged specs of a Mac need of the computer beside MOLDA: KiCad's kicad-cli, for pino, and CalculiX's ccx,
// for limite, each where the manual's steps leave it (docs/manual/install.md). macos.yml installs both.

import { join } from 'node:path'

/** Homebrew's link to it, and the one inside the app, which pino finds too. */
const KICAD_CLI = ['/opt/homebrew/bin/kicad-cli', '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli']

/** Where the manual links ccx from, under the person's home. */
export const ccxLink = (home) => join(home, '.local', 'bin', 'ccx')

/**
 * Whether those specs run here: `{ run: true }`, else `{ skip }` or `{ fail }` with why. Under CI a program that is not
 * there fails, since that is where it is proved, unless a run asked for by hand turned the programs off.
 */
export function outsideStanding({ home, env, exists }) {
  const missing = []
  if (!KICAD_CLI.some((path) => exists(path))) missing.push(`KiCad's kicad-cli (${KICAD_CLI.join(' or ')})`)
  if (!exists(ccxLink(home))) missing.push("CalculiX's ccx (~/.local/bin/ccx)")
  if (missing.length === 0) return { run: true }
  const why = `not installed here: ${missing.join(' and ')}. docs/manual/install.md says how to install them`
  if (env.MOLDA_OUTSIDE_PROGRAMS === 'off') return { skip: `turned off by hand for this run, and ${why}` }
  return env.CI === 'true' ? { fail: why } : { skip: why }
}
