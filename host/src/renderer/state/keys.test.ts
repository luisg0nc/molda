import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { hint, keyName, pressed, which } from './keys'

afterEach(() => vi.unstubAllGlobals())

const on = (platform: string): void => {
  vi.stubGlobal('window', { molda: { platform } })
}

const cmdP = { key: 'p', code: 'KeyP', metaKey: true }
const ctrlP = { key: 'p', code: 'KeyP', ctrlKey: true }

it("shows and hears a Mac's keys where the bridge says darwin", () => {
  on('darwin')
  expect([hint('picker.open'), pressed(cmdP, 'picker.open'), pressed(ctrlP, 'picker.open'), keyName(cmdP)]).toEqual(['Cmd+P', true, false, 'Cmd+P'])
  expect([hint('shelf.place', 2), which({ key: '3', code: 'Digit3', metaKey: true }, 'shelf.place')]).toEqual(['Cmd+3', 2])
})

it("shows and hears Linux's keys where it says linux", () => {
  on('linux')
  expect([hint('picker.open'), pressed(cmdP, 'picker.open'), pressed(ctrlP, 'picker.open'), keyName(cmdP)]).toEqual(['Ctrl+P', false, true, 'Meta+P'])
})

it("goes by Linux's keys where there is no window or no bridge, as under a unit test", () => {
  expect(hint('picker.open')).toBe('Ctrl+P')
  vi.stubGlobal('window', {})
  expect(hint('picker.open')).toBe('Ctrl+P')
})

const RENDERER = resolve(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

// The table's own functions are told the platform; in the window this module alone tells them, and a key is shown from
// `hint`, never from a row's `keys`, which are Linux's.
it('is the one way the window asks the table', () => {
  const direct = sources(RENDERER)
    .filter((path) => relative(RENDERER, path) !== join('state', 'keys.ts'))
    .filter((path) => {
      const text = readFileSync(path, 'utf8')
      const imported = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*shared\/keys'/g)].flatMap((found) => found[1]!.split(',').map((one) => one.trim()))
      return imported.some((one) => /^(hint|pressed|which|keyName)\b/.test(one)) || /\brow\.keys\b/.test(text)
    })
  expect(direct.map((path) => relative(RENDERER, path))).toEqual([])
})
