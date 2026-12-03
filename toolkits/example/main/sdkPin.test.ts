// `@molda/sdk` comes from a file on a release of MOLDA's repository, never from a registry. The example is what an author
// copies, so its `package.json` names that address as the dependency itself, in MOLDA's repository too, where the
// workspace links it to its own `sdk/` from outside this folder. A copy keeps the address, and nothing else passes. This
// also holds the version in the address to what the toolkit says it is written against.

import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const manifest = read('../package.json') as {
  devDependencies: Record<string, string>
  pnpm?: { overrides?: Record<string, string> }
}
const toolkit = read('../toolkit.json') as { sdk: string }

const RELEASED = /^https:\/\/github\.com\/luisg0nc\/molda\/releases\/download\/sdk-v(\d+\.\d+\.\d+)\/molda-sdk-\1\.tgz$/
const address = manifest.devDependencies['@molda/sdk']!

test('the SDK is a released file, named as the dependency itself, with no override', () => {
  expect(manifest.pnpm?.overrides?.['@molda/sdk']).toBeUndefined()
  expect(address).toMatch(RELEASED)
})

test("the manifest's sdk range takes the version in the address", () => {
  const [major, minor, patch] = RELEASED.exec(address)![1]!.split('.').map(Number) as [number, number, number]
  expect(toolkit.sdk).toMatch(/^\^[1-9]\d*\.\d+\.\d+$/)
  const [from, fromMinor, fromPatch] = toolkit.sdk.slice(1).split('.').map(Number) as [number, number, number]
  expect(major).toBe(from)
  expect(minor > fromMinor || (minor === fromMinor && patch >= fromPatch)).toBe(true)
})
