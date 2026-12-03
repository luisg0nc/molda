// The spaces a scene content's `.glb` may be in (`SceneContent.space`), and what takes each into the item's frame:
// millimetres, Z up. It is put at the content's root, so all below the item is said in the item's frame whichever the
// file is in. The window draws by it (`renderer/scene/content.ts`) and main reads the file by it (`refCentre.ts`).

import type { SceneContent } from '@molda/sdk'

export type Space = NonNullable<SceneContent['space']>

/** 4x4, column-major (as three.js `Matrix4.elements`). */
const TO_ITEM: Record<Space, readonly number[]> = {
  'mm-z-up': [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  // glTF's metres with Y up: a thousand times, and a quarter turn about X, which has its Y up and its +Z to the front.
  gltf: [1000, 0, 0, 0, 0, 0, 1000, 0, 0, -1000, 0, 0, 0, 0, 0, 1]
}

export const isSpace = (value: unknown): value is Space => typeof value === 'string' && Object.hasOwn(TO_ITEM, value)

/** The matrix that takes a file in this space into the item's frame; none said is the item's own. */
export const spaceMatrix = (space: Space = 'mm-z-up'): number[] => [...TO_ITEM[space]]
