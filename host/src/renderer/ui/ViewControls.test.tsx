import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ORIGIN } from '@molda/sdk'
import { plainText } from '../../test/plainText'
import { SceneView } from './SceneView'
import { ViewControls } from './ViewControls'
import type { Projection } from '../scene/Scene'

const draw = (projection: Projection = 'perspective'): string =>
  renderToStaticMarkup(<ViewControls projection={projection} onView={() => {}} onProjection={() => {}} onFit={() => {}} />)
const button = (html: string, name: string): string => new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0] ?? ''
const item = { id: 'todo', toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready' as const, views: [] }

describe("a scene's camera controls", () => {
  test('are a cube with Top, Front, Right and its corner for Iso, each with its key', () => {
    const html = draw()
    for (const [name, key] of [['Top view', '4'], ['Front view', '2'], ['Right view', '3'], ['Iso view', '1']] as const) {
      expect(button(html, name)).toContain(`aria-keyshortcuts="${key}"`)
    }
    expect(plainText(html)).toContain('Top')
  })

  test('keep Back, Left and Bottom behind a press', () => {
    const html = draw()
    expect(button(html, 'More views')).toContain('aria-expanded="false"')
    for (const name of ['Back', 'Left', 'Bottom']) expect(html).not.toContain(`>${name}<`)
  })

  test('say the projection there is, and have Fit, with their keys', () => {
    const html = draw('ortho')
    expect(html).toContain('role="group" aria-label="Projection"')
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Perspective<\/button>/)
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-keyshortcuts="O"[^>]*>Ortho/)
    expect(draw()).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Perspective<\/button>/)
    expect(button(html, 'Fit')).toContain('aria-keyshortcuts="F"')
  })

  test('are on a scene, the Assembly too, and not on a side of Compare', () => {
    expect(renderToStaticMarkup(<SceneView label="assembly" of="assembly" items={[item]} />)).toContain('aria-label="Camera"')
    expect(renderToStaticMarkup(<SceneView label="side" of="todo" items={[item]} compared={{ side: 'from', build: 1 }} />)).not.toContain('aria-label="Camera"')
  })
})
