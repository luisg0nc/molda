// The ink of a part's lines in the Edges style and of its Section's faces: dark on a light part and light on a dark one, in either theme. The two
// inks are the two themes' --ink (`styles/tokens.css`), read from the window's own stylesheet.

import { Color, type Material } from 'three'

/** Both themes' --ink: the light theme's, which is dark, and the dark theme's. What is used with no window to read. */
export const INKS = { onLight: '#1E2427', onDark: '#E6EAEC' } as const

export type Inks = { onLight: string; onDark: string }

const luminance = ({ r, g, b }: Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** Middle grey, in the same linear terms a material's colour is read in. */
const MIDDLE = luminance(new Color(0x808080))

type Coloured = Material & { color?: Color; map?: unknown; vertexColors?: boolean }

/** Whether a colour is light: a dark ink goes over it. */
export const isLightColour = (colour: Color | string): boolean => luminance(new Color(colour)) >= MIDDLE

/**
 * Whether a surface is light, by its first material's colour as read: a texture or colours of its points, which say
 * nothing of one colour, count as light, and so does a material with no colour.
 */
export function isLightSurface(material: Material | Material[]): boolean {
  const first = ([] as Material[]).concat(material)[0] as Coloured | undefined
  if (!first || first.map || first.vertexColors || !first.color) return true
  return isLightColour(first.color)
}

let read: Inks | null = null

/** Each theme's --ink, as the window's stylesheet has them; `INKS` where it has none to read. */
export function themeInks(): Inks {
  if (read) return read
  if (typeof document === 'undefined' || !document.styleSheets) return INKS
  let onLight: string | null = null
  let onDark: string | null = null
  const inkOf = (rules: CSSRuleList): string | null => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && rule.selectorText === ':root') {
        const ink = rule.style.getPropertyValue('--ink').trim()
        if (ink) return ink
      }
    }
    return null
  }
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    onLight ??= inkOf(rules)
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule && rule.media.mediaText.includes('prefers-color-scheme: dark')) onDark ??= inkOf(rule.cssRules)
    }
  }
  if (!onLight || !onDark) return INKS
  return (read = { onLight, onDark })
}
