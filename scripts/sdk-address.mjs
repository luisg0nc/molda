// How a toolkit names `@molda/sdk` once it stands alone: the file on its own release of MOLDA's repository, as the
// dependency itself, with no range and no override. The `@molda` name on npm belongs to someone else, so nothing may
// ask a registry for it. Inside MOLDA's workspace a toolkit keeps a range, which is linked to `sdk/`, and the address
// in an override. This turns that form into the one that stands alone, for the toolkit's own repository:
//
//   node scripts/sdk-address.mjs <folder>
//
// It rewrites `<folder>/package.json` and nothing else.

import { realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SDK = '@molda/sdk'
/** The one address `@molda/sdk` comes from: the file on its own release, tag and name of one version. */
export const RELEASED = /^https:\/\/github\.com\/luisg0nc\/molda\/releases\/download\/sdk-v(\d+\.\d+\.\d+)\/molda-sdk-\1\.tgz$/
export const RELEASED_AS = 'https://github.com/luisg0nc/molda/releases/download/sdk-v<version>/molda-sdk-<version>.tgz'
export const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

/** An override's key that reaches the SDK: its name, with a version or a parent too. */
const OF_SDK = /(^|>)@molda\/sdk(@|$)/

/** An address as it may be printed: a signed one keeps its secret in its query, a name or a password. */
export function shown(address) {
  const url = URL.parse(address)
  return url && /^https?:$/.test(url.protocol) ? `${url.origin}${url.pathname}` : address
}

/** Why a `package.json` does not name `@molda/sdk` as a toolkit that stands alone must, or null where it does. */
export function sdkManifestProblem(manifest) {
  for (const [where, overrides] of [['pnpm.overrides', manifest.pnpm?.overrides], ['resolutions', manifest.resolutions]]) {
    if (Object.keys(overrides ?? {}).some((key) => OF_SDK.test(key))) {
      return `package.json overrides ${SDK} under ${where}. Its address is the dependency itself`
    }
  }
  const addresses = new Set()
  for (const section of SECTIONS) {
    const named = manifest[section]?.[SDK]
    if (named === undefined) continue
    if (!RELEASED.test(named)) return `package.json's ${section} names ${SDK} as ${shown(named)}, which is not ${RELEASED_AS}`
    addresses.add(named)
  }
  if (addresses.size === 0) return `package.json does not name ${SDK}`
  return addresses.size > 1 ? `package.json names ${SDK} by two addresses` : null
}

/**
 * The manifest as it stands alone: the address of its override as the dependency, and the override gone. One that
 * already stands alone is answered as it is. Throws why where it can be made neither.
 */
export function byAddress(manifest) {
  const made = structuredClone(manifest)
  const address = made.pnpm?.overrides?.[SDK]
  if (address !== undefined) {
    if (!RELEASED.test(address)) {
      throw new Error(`package.json's override for ${SDK} is ${shown(address)}, which is not ${RELEASED_AS}`)
    }
    const version = RELEASED.exec(address)[1]
    for (const section of SECTIONS) {
      const named = made[section]?.[SDK]
      if (named === undefined) continue
      // The override wins over a range without a word, so a range of another version is a mistake to stop at.
      if (named !== `^${version}` && named !== address) {
        throw new Error(`package.json's ${section} names ${SDK} as ${shown(named)}, and the override is of ${version}`)
      }
      made[section][SDK] = address
    }
    delete made.pnpm.overrides[SDK]
    if (Object.keys(made.pnpm.overrides).length === 0) delete made.pnpm.overrides
    if (Object.keys(made.pnpm).length === 0) delete made.pnpm
  }
  const problem = sdkManifestProblem(made)
  if (problem) throw new Error(problem)
  return made
}

export const written = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`

async function main(args) {
  const [folder, ...more] = args
  if (!folder || folder.startsWith('--') || more.length > 0) {
    console.error('usage: node scripts/sdk-address.mjs <folder>')
    process.exitCode = 2
    return
  }
  try {
    const file = join(resolve(folder), 'package.json')
    const made = byAddress(JSON.parse(await readFile(file, 'utf8')))
    await writeFile(file, written(made))
    console.log(`${SDK}  ${SECTIONS.map((section) => made[section]?.[SDK]).find(Boolean)}`)
  } catch (e) {
    console.error(`package.json is as it was: ${e.message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
