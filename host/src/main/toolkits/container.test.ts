import { expect, test } from 'vitest'
import type { ToolkitManifest } from '@molda/sdk'
import { containerOf, platformOf } from './container'

const amd = `sha256:${'a'.repeat(64)}`
const manifest = (container?: ToolkitManifest['container']): ToolkitManifest => ({
  id: 'kit', name: 'Kit', version: '1.0.0', sdk: '^1.2.0', description: 'A kit', items: [], dependsOn: [], views: [], panels: [],
  ...(container ? { container } : {})
})

test("containerOf answers the image by its platform's digest, with no network unless it says so", () => {
  const m = manifest({ image: 'ghcr.io/someone/kit-engine', digests: { 'linux/amd64': amd } })
  expect(containerOf(m, 'linux/amd64')).toEqual({ ref: `ghcr.io/someone/kit-engine@${amd}`, network: false })
  expect(containerOf(manifest({ ...m.container!, network: true, shm: '1g' }), 'linux/amd64')).toEqual({ ref: `ghcr.io/someone/kit-engine@${amd}`, network: true, shm: '1g' })
})

test('containerOf answers null for a platform with no digest, and for a manifest with no container', () => {
  expect(containerOf(manifest({ image: 'ghcr.io/someone/kit-engine', digests: { 'linux/amd64': amd } }), 'linux/arm64')).toBeNull()
  expect(containerOf(manifest(), 'linux/amd64')).toBeNull()
})

test("this computer's platform is a Linux of its processor, a Mac's too, and none for another processor", () => {
  expect(platformOf('x64')).toBe('linux/amd64')
  expect(platformOf('arm64')).toBe('linux/arm64')
  expect(platformOf('ia32')).toBeNull()
})
