import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Color, DataTexture, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial } from 'three'
import { describe, expect, test } from 'vitest'
import { INKS, isLightSurface, themeInks } from './ink'

describe('a surface is light or dark', () => {
  const of = (hex: string) => new MeshStandardMaterial({ color: new Color(hex) })

  test('by the luminance of its colour as read, the middle grey deciding', () => {
    expect(isLightSurface(of('#ffffff'))).toBe(true)
    expect(isLightSurface(of('#e3dccb'))).toBe(true)
    expect(isLightSurface(of('#000000'))).toBe(false)
    expect(isLightSurface(of('#1c2124'))).toBe(false)
    expect(isLightSurface(of('#7a7a7a'))).toBe(false)
    expect(isLightSurface(of('#858585'))).toBe(true)
    // A saturated blue is dark, a yellow light.
    expect(isLightSurface(of('#2040c0'))).toBe(false)
    expect(isLightSurface(of('#f5c400'))).toBe(true)
  })

  test('by its first material; light with a texture, colours of its points or no colour at all', () => {
    expect(isLightSurface([of('#000000'), of('#ffffff')])).toBe(false)
    expect(isLightSurface(new MeshBasicMaterial({ color: 0x000000, map: new DataTexture() }))).toBe(true)
    expect(isLightSurface(new MeshBasicMaterial({ color: 0x000000, vertexColors: true }))).toBe(true)
    expect(isLightSurface(new ShaderMaterial())).toBe(true)
    expect(isLightSurface([])).toBe(true)
  })
})

describe('the two inks', () => {
  test("are the two themes' --ink, as tokens.css has them", () => {
    const sheet = readFileSync(join(__dirname, '../styles/tokens.css'), 'utf8')
    const inks = [...sheet.matchAll(/--ink:\s*(#[0-9A-Fa-f]{6});/g)].map((one) => one[1]!.toLowerCase())
    expect(inks).toEqual([INKS.onLight, INKS.onDark].map((one) => one.toLowerCase()))
  })

  test('with no window to read, are those', () => {
    expect(themeInks()).toEqual(INKS)
  })
})
