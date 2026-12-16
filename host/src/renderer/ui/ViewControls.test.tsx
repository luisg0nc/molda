import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ORIGIN } from '@molda/sdk'
import { plainText } from '../../test/plainText'
import { displayCard } from '../state/display'
import { SceneView } from './SceneView'
import { ViewControls } from './ViewControls'
import type { Projection } from '../scene/Scene'

const draw = (projection: Projection = 'perspective'): string =>
  renderToStaticMarkup(<ViewControls projection={projection} onView={() => {}} onProjection={() => {}} onFit={() => {}} />)
const button = (html: string, name: string): string => new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0] ?? ''
const item = { id: 'todo', toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready' as const, views: [] }

describe("a scene's camera controls", () => {
  test('are a cube whose six faces are buttons, in the order Tab takes them, with Iso beside it, and no menu', () => {
    const html = draw()
    const faces = [...html.matchAll(/<button[^>]*class="view-cube-face"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1])
    expect(faces).toEqual(['Top view', 'Front view', 'Right view', 'Back view', 'Left view', 'Bottom view'])
    for (const [name, key] of [['Top view', '4'], ['Front view', '2'], ['Right view', '3'], ['Iso view', '1']] as const) {
      expect(button(html, name)).toContain(`aria-keyshortcuts="${key}"`)
    }
    for (const name of ['Back view', 'Left view', 'Bottom view']) expect(button(html, name)).not.toContain('aria-keyshortcuts')
    expect(plainText(html)).toContain('Bottom')
    expect(html).not.toContain('More views')
    expect(html).not.toContain('role="menu"')
  })

  test('draw each face turned before the scene has drawn at all, so that none lies on another', () => {
    const turns = [...draw().matchAll(/style="transform:(matrix3d\([^"]*\))"/g)].map((m) => m[1])
    expect(turns).toHaveLength(6)
    expect(new Set(turns).size).toBe(6)
  })

  test('have Fit, one press that says the projection in use, and Display, each with its key', () => {
    const html = draw('ortho')
    expect(button(html, 'Fit')).toContain('aria-keyshortcuts="F"')
    expect(html).toMatch(/<button[^>]*aria-keyshortcuts="O"[^>]*>Ortho <kbd/)
    expect(html).not.toContain('Perspective<')
    expect(draw()).toMatch(/<button[^>]*aria-keyshortcuts="O"[^>]*>Perspective <kbd/)
    // It turns to the other, which is said to who points at it.
    expect(html).toContain('title="Orthographic: turn to perspective (O)"')
    expect(draw()).toContain('title="Perspective: turn to orthographic (O)"')
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-keyshortcuts="D"[^>]*>Display <kbd/)
  })

  test('have the Display card up once it is opened, and not before', () => {
    expect(draw()).not.toContain('aria-label="Display"')
    displayCard.toggle()
    const html = draw()
    expect(html).toContain('role="group" aria-label="Display"')
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*aria-keyshortcuts="D"/)
    displayCard.reset()
  })

  test('the background behind a scene is the one chosen, on a side of Compare too', () => {
    for (const html of [renderToStaticMarkup(<SceneView label="assembly" of="assembly" items={[item]} />), renderToStaticMarkup(<SceneView label="side" of="todo" items={[item]} compared={{ side: 'from', build: 1 }} />)]) {
      expect(html).toMatch(/<div class="scene-view"[^>]*data-ground="floor"/)
    }
  })

  test('are on a scene, the Assembly too, and not on a side of Compare', () => {
    const whole = renderToStaticMarkup(<SceneView label="assembly" of="assembly" items={[item]} />)
    expect(whole).toContain('aria-label="Camera"')
    expect(whole).toContain('class="axis-marker"')
    const side = renderToStaticMarkup(<SceneView label="side" of="todo" items={[item]} compared={{ side: 'from', build: 1 }} />)
    expect(side).not.toContain('aria-label="Camera"')
    expect(side).not.toContain('axis-marker')
  })
})
