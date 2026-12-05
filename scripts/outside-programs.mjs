// What the packaged specs of a Mac need of the computer beside MOLDA: KiCad's kicad-cli, for pino, and CalculiX's ccx,
// for limite, each where the manual's steps leave it (docs/manual/install.md). macos.yml installs both.

import { join } from 'node:path'

/** Homebrew's link to it, and the one inside the app, which pino finds too. */
const KICAD_CLI = ['/opt/homebrew/bin/kicad-cli', '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli']

/** Where the manual links ccx from, under the person's home. */
export const ccxLink = (home) => join(home, '.local', 'bin', 'ccx')

export const hasKicad = (exists) => KICAD_CLI.some((path) => exists(path))

/** KiCad's own settings, in the home pino gives it in its cache, by their path in a run's profile. */
const KICAD_SETTINGS = /^\/cache\/toolkits\/pino\/kicad\/config\/[^/]+\/kicad_common\.json$/

/**
 * What of a kept file is held to naming no folder of a copy of the app: all of it, but of KiCad's own settings the one
 * value `system.working_dir`. KiCad writes there the folder kicad-cli ran in, which is pino's engine's, inside the app.
 * pino never reads it and kicad-cli does not use it (luisg0nc/pino#31).
 */
export function heldWords(file, words) {
  if (!KICAD_SETTINGS.test(file)) return words
  let settings
  try {
    settings = JSON.parse(words)
  } catch {
    return words
  }
  delete settings?.system?.working_dir
  return JSON.stringify(settings)
}

/**
 * Whether those specs run here: `{ run: true }`, else `{ skip }` or `{ fail }` with why. Under CI a program that is not
 * there fails, since that is where it is proved, unless a run asked for by hand turned the programs off.
 */
export function outsideStanding({ home, env, exists }) {
  const missing = []
  if (!hasKicad(exists)) missing.push(`KiCad's kicad-cli (${KICAD_CLI.join(' or ')})`)
  if (!exists(ccxLink(home))) missing.push("CalculiX's ccx (~/.local/bin/ccx)")
  if (missing.length === 0) return { run: true }
  const why = `not installed here: ${missing.join(' and ')}. docs/manual/install.md says how to install them`
  if (env.MOLDA_OUTSIDE_PROGRAMS === 'off') return { skip: `turned off by hand for this run, and ${why}` }
  return env.CI === 'true' ? { fail: why } : { skip: why }
}
