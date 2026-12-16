import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SURFACE } from '../main/frame'
import { contrast } from './contrast'

it('is the ratio WCAG gives', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
  expect(contrast('#ffffff', '#ffffff')).toBe(1)
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.478, 2)
  expect(contrast('#22252A', '#F1EFEA')).toBeGreaterThan(12)
})

const TOKENS = readFileSync(resolve(__dirname, '../renderer/styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** What one theme's block of tokens.css declares, by name. */
const declared = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
const [lightBlock = '', darkBlock = ''] = TOKENS.split('@media (prefers-color-scheme: dark)')
const LIGHT = declared(lightBlock)
// The dark block says only what differs: the rest is the light one's.
const THEMES = { light: LIGHT, dark: { ...LIGHT, ...declared(darkBlock) } }

const SOLID = ['accent', 'axis-x', 'axis-y', 'axis-z', 'fail', 'ground', 'ink', 'ink-2', 'muted', 'ok', 'on-accent', 'raised', 'steel', 'steel-edge', 'sunk', 'surface', 'warn']
/** Seen through: lines, the pegboard's dots and the wash of the accent. */
const CLEAR = ['accent-soft', 'dot', 'line', 'line-2']

/** The tokens text is set in. `--accent` and `--accent-soft` are fills, and are none of them. */
const TEXT = ['ink', 'ink-2', 'muted', 'ok', 'warn', 'fail', 'axis-x', 'axis-y', 'axis-z']
const SURFACES = ['ground', 'surface', 'raised', 'sunk']

/** A colour written rgba(r, g, b, a) as it shows over a solid one. */
function over(clear: string, solid: string): string {
  const [r, g, b, a] = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(clear)!.slice(1).map(Number)
  return `#${[r!, g!, b!].map((c, i) => Math.round(c * a! + parseInt(solid.slice(1 + i * 2, 3 + i * 2), 16) * (1 - a!)).toString(16).padStart(2, '0')).join('')}`
}

describe.each(Object.entries(THEMES))('the %s theme', (theme, of) => {
  it('has every colour: the solid ones as #rrggbb, the rest as rgba()', () => {
    for (const name of SOLID) expect([name, of[name]]).toEqual([name, expect.stringMatching(/^#[0-9A-F]{6}$/i)])
    for (const name of CLEAR) expect([name, of[name]]).toEqual([name, expect.stringMatching(/^rgba\(/)])
    expect(Object.keys(of).filter((name) => /^(#|rgba?\()/.test(of[name]!)).sort()).toEqual([...SOLID, ...CLEAR].sort())
  })

  it.each(TEXT.flatMap((text) => SURFACES.map((on) => [text, on])))('reads --%s on --%s at 4.5:1', (text, on) => {
    expect(contrast(of[text!]!, of[on!]!)).toBeGreaterThanOrEqual(4.5)
  })

  it('reads --on-accent on --accent at 4.5:1', () => {
    expect(contrast(of['on-accent']!, of.accent!)).toBeGreaterThanOrEqual(4.5)
  })

  // What is washed with the accent has words on it, in these two alone.
  it.each(['ink', 'ink-2'].flatMap((text) => SURFACES.map((on) => [text, on])))('reads --%s on --accent-soft over --%s at 4.5:1', (text, on) => {
    expect(contrast(of[text!]!, over(of['accent-soft']!, of[on!]!))).toBeGreaterThanOrEqual(4.5)
  })

  it('paints the window in --ground before its first frame', () => {
    expect(SURFACE[theme as 'light' | 'dark']).toBe(of.ground)
  })
})

it('has one accent, the same in both themes', () => {
  expect(THEMES.light.accent).toBe('#F5C400')
  expect(THEMES.dark.accent).toBe('#F5C400')
})
