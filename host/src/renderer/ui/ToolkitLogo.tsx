// A toolkit's logo: who something is of, never how it stands. It is the toolkit's own drawing in its own colours, a
// picture from `molda-toolkit://` and never inlined, so nothing of it runs or styles the window, and the window puts no
// tone of its own on it. A toolkit with no icon that can be drawn has the neutral mark, its name's first letter.

import { useState } from 'react'
import { APP } from '../../shared/app'
import type { ShownIcon, ToolkitFace } from '../../shared/toolkits'

/** The largest box the small drawing is drawn in. */
const SMALL_UP_TO = 20

const address = ({ id, stamp }: ShownIcon, path: string): string => `${APP.name}-toolkit://${id}/${path.split('/').map(encodeURIComponent).join('/')}?v=${stamp}`

export interface ToolkitLogoProps extends ToolkitFace {
  /** The side of its square box, in px. */
  size: 16 | 20 | 24 | 32
  /**
   * The toolkit's name is not written beside it, so the logo carries it. Left out, the name is beside it and the logo
   * says nothing of its own. A logo is never alone with neither.
   */
  named?: boolean
}

export function ToolkitLogo({ name, icon, size, named = false }: ToolkitLogoProps) {
  /** The address of the one whose picture did not come, so that another is tried anew. */
  const [broken, setBroken] = useState<string | null>(null)
  const files = icon && size <= SMALL_UP_TO ? (icon.small ?? icon) : icon
  const light = icon && files ? address(icon, files.light) : null
  if (icon && files && light !== null && broken !== light) {
    return (
      <img className="toolkit-logo" alt={named ? name : ''} title={named ? name : undefined} width={size} height={size} src={light} draggable={false} onError={() => setBroken(light)} />
    )
  }
  // The letter is the sheet's to draw: it is a picture, and no text of what is beside it.
  const initial = (Array.from(name.trim())[0] ?? '').toLocaleUpperCase()
  return (
    <span
      className="toolkit-logo toolkit-logo-neutral"
      data-initial={initial}
      {...(named ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.68) }}
    />
  )
}
