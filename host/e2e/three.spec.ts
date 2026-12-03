// One three.js in the built window: `three` and `three/addons/<path>` are bare names there, for the app and for a
// toolkit's UI alike, and all of them are the app's own copy. `pnpm build` first.
import { expect, test } from '@playwright/test'
import { THREE_VERSION } from '../../sdk/src/version'
import { launch, tempProject } from './launch'

test("the example's three is the app's own copy, and an addon it imports is built on it", async () => {
  const { app, page } = await launch({ project: tempProject() })
  try {
    await expect.poll(() => page.evaluate(() => window.__moldaTest?.probes.three !== undefined)).toBe(true)
    expect(
      await page.evaluate(() => {
        const probe = window.__moldaTest!.probes.three as {
          Group: unknown
          hostGroup: unknown
          ConvexHull: new () => { setFromPoints(points: unknown[]): { containsPoint(point: unknown): boolean } }
          Vector3: new (x: number, y: number, z: number) => unknown
        }
        const corners = [[0, 0, 0], [2, 0, 0], [0, 2, 0], [0, 0, 2]].map(([x, y, z]) => new probe.Vector3(x, y, z))
        const hull = new probe.ConvexHull().setFromPoints(corners)
        return {
          oneCopy: probe.Group === probe.hostGroup,
          inside: hull.containsPoint(new probe.Vector3(0.2, 0.2, 0.2)),
          outside: hull.containsPoint(new probe.Vector3(2, 2, 2))
        }
      })
    ).toEqual({ oneCopy: true, inside: true, outside: false })

    // Anything else that asks the window for the bare names has the same modules. As a string, so that nothing between
    // here and the window rewrites `import()`.
    expect(
      await page.evaluate(`Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js')]).then(([three, gltf]) => ({
        same: three.Group === window.__moldaTest.probes.three.hostGroup,
        revision: three.REVISION,
        addon: typeof gltf.GLTFLoader
      }))`)
    ).toEqual({ same: true, revision: THREE_VERSION.split('.')[1], addon: 'function' })

    // The map is let in by its hash alone: no other script written into the page runs.
    expect(
      await page.evaluate(() => {
        const script = Object.assign(document.createElement('script'), { textContent: 'document.documentElement.dataset.inline = "ran"' })
        document.head.append(script)
        return document.documentElement.dataset.inline ?? 'refused'
      })
    ).toBe('refused')
  } finally {
    await app.close()
  }
})
