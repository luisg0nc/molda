// The pins of the marks in a scene: a small disc that faces the camera for each mark with a scene anchor that is not
// resolved, in the group of its item, so that it stands where the item does. And what a click with the pin tool asks
// for. Every Scene draws them so, the one a picture is drawn in too (`Scene.setMarks`).

import type { Mark, Vec3 } from '@molda/sdk'
import { DataTexture, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'
import type { NewMark } from '../../shared/marks'
import type { Drawn } from './content'
import { OVERLAY } from './picking'
import type { Pick, Scene } from './Scene'

/** The disc's size on the screen, whatever the distance: about a twentieth of the view's height. */
const PIN_SIZE = 0.022
const PIN_COLOUR = [0xd9, 0x2b, 0x6a]
/** Texels across. */
const ACROSS = 64

/** A disc with a white rim, which shows on whatever is behind it. */
function discTexture(): DataTexture {
  const data = new Uint8Array(ACROSS * ACROSS * 4)
  for (let y = 0; y < ACROSS; y++) {
    for (let x = 0; x < ACROSS; x++) {
      const out = Math.hypot(x + 0.5 - ACROSS / 2, y + 0.5 - ACROSS / 2) / (ACROSS / 2)
      const colour = out > 0.72 ? [255, 255, 255] : PIN_COLOUR
      data.set([...colour, out <= 1 ? 255 : 0], (y * ACROSS + x) * 4)
    }
  }
  const texture = new DataTexture(data, ACROSS, ACROSS)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

export class MarkPins {
  private marks: Mark[] = []
  /** By mark id. */
  private readonly drawn = new Map<string, Sprite>()
  private look: SpriteMaterial | null = null
  private scale = 1

  /**
   * What the pins' size is multiplied by: 1 in perspective, where a pin keeps its size on the screen by itself. An
   * orthographic camera draws a pin's size in mm, so there it is what the camera sees from top to bottom, to what one
   * in perspective sees at a distance of 1 for each mm.
   */
  scaleBy(scale: number): void {
    this.scale = scale
    for (const sprite of this.drawn.values()) sprite.scale.set(PIN_SIZE * scale, PIN_SIZE * scale, 1)
  }

  set(marks: Mark[]): void {
    this.marks = marks.filter((mark) => mark.anchor.in === 'scene' && mark.status !== 'resolved')
  }

  /** Puts a pin in the group of each item that is drawn and has one, and takes away every other. */
  sync(items: Drawn[]): void {
    const byId = new Map(items.filter((one) => one.root).map((one) => [one.item.id, one.group]))
    const wanted = new Set<string>()
    for (const { id, item, anchor } of this.marks) {
      const group = byId.get(item)
      if (!group || anchor.in !== 'scene') continue
      wanted.add(id)
      let sprite = this.drawn.get(id)
      if (!sprite) this.drawn.set(id, (sprite = this.make(id)))
      if (sprite.parent !== group) group.add(sprite)
      sprite.position.fromArray(anchor.point)
    }
    for (const [id, sprite] of this.drawn) {
      if (wanted.has(id)) continue
      sprite.removeFromParent()
      this.drawn.delete(id)
    }
  }

  private make(id: string): Sprite {
    // Over everything: a pin in the middle of a solid is still seen.
    this.look ??= new SpriteMaterial({ map: discTexture(), sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true })
    const sprite = new Sprite(this.look)
    sprite.scale.set(PIN_SIZE * this.scale, PIN_SIZE * this.scale, 1)
    sprite.renderOrder = 10
    sprite.userData = { [OVERLAY]: true, mark: id }
    return sprite
  }

  /** The pins drawn, each with its mark's id. */
  all(): Array<[string, Sprite]> {
    return [...this.drawn]
  }

  dispose(): void {
    this.marks = []
    this.sync([])
    this.look?.map?.dispose()
    this.look?.dispose()
    this.look = null
  }
}

/** The new mark a click with the pin tool asks for: a pin where it was, in the item's frame; null for a click on nothing. */
export function pinOfClick(scene: { inItemFrame: Scene['inItemFrame'] }, { ref, item, point, build }: Pick): NewMark | null {
  if (item === null || point === null) return null
  const inItem: Vec3 | null = scene.inItemFrame(item, point)
  return inItem && { item, note: '', anchor: { in: 'scene', ref, point: inItem }, ...(build === undefined ? {} : { drawn: build }) }
}
