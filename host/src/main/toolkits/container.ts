// An engine in a container: what the manifest offers for this computer. What a run of the runtime is made of is here
// too, pure, so that it can be held whole by a test; `engine.ts` runs it.

import type { ContainerPlatform, ToolkitManifest } from '@molda/sdk'

/** What a toolkit's engine runs in on this platform: its image by digest, and what the engine may reach. */
export interface ContainerOffer {
  /** `image@sha256:…`: never a tag. */
  ref: string
  network: boolean
  shm?: string
}

/** The platform of an image this computer runs: a Linux of its processor, a Mac's runtime too. Null for another. */
export function platformOf(arch: string = process.arch): ContainerPlatform | null {
  return arch === 'x64' ? 'linux/amd64' : arch === 'arm64' ? 'linux/arm64' : null
}

/** The image the manifest names for `platform`; null where it names none. */
export function containerOf(manifest: ToolkitManifest, platform: ContainerPlatform | null): ContainerOffer | null {
  const digest = platform === null ? undefined : manifest.container?.digests[platform]
  if (!manifest.container || digest === undefined) return null
  const { image, network = false, shm } = manifest.container
  return { ref: `${image}@${digest}`, network, ...(shm ? { shm } : {}) }
}
