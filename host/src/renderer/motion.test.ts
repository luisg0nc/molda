import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const anime = vi.hoisted(() => ({ animate: vi.fn(() => 'running') }))
vi.mock('animejs', () => anime)

import { animate, motionOn } from './motion'

/** A window as far as motion asks about one. */
function windowWith({ reduced = false, search = '' } = {}): void {
  vi.stubGlobal('window', { location: { search }, matchMedia: (query: string) => ({ matches: reduced && query === '(prefers-reduced-motion: reduce)' }) })
}

beforeEach(() => anime.animate.mockClear())
afterEach(() => vi.unstubAllGlobals())

it('is on in a window of a person who has asked for nothing less', () => {
  windowWith()
  expect(motionOn()).toBe(true)
})

it('is off under reduced motion', () => {
  windowWith({ reduced: true })
  expect(motionOn()).toBe(false)
})

it('is off in a window that runs under test', () => {
  windowWith({ search: '?test=1' })
  expect(motionOn()).toBe(false)
})

it('is off where there is no window', () => {
  expect(motionOn()).toBe(false)
})

it('is asked each time: the setting of the desktop may change while the window runs', () => {
  windowWith({ reduced: true })
  expect(motionOn()).toBe(false)
  windowWith()
  expect(motionOn()).toBe(true)
})

it('hands anime.js the targets and the rest', () => {
  windowWith()
  expect(animate({ targets: '.one', opacity: [0, 1], duration: 300 })).toBe('running')
  expect(anime.animate).toHaveBeenCalledWith('.one', { opacity: [0, 1], duration: 300 })
})

it('does nothing with motion off, so what is drawn stands as its stylesheet has it', () => {
  windowWith({ reduced: true })
  expect(animate({ targets: '.one', opacity: [0, 1] })).toBeNull()
  expect(anime.animate).not.toHaveBeenCalled()
})

// Held by the typecheck (`pnpm typecheck`), which fails on an `@ts-expect-error` with no error under it: never run.
export function whatTheTypesTake(one: HTMLElement, drawn: SVGElement, found: NodeListOf<HTMLElement>): void {
  animate({ targets: one, opacity: [0, 1], duration: 300, ease: 'outQuart' })
  animate({ targets: [one, drawn], translateY: { from: -24, to: 0 }, delay: (_target?: unknown, i = 0) => i * 70 })
  animate({ targets: found, rotate: { from: 4 }, onComplete: () => {} })
  animate({ targets: '.one', translateY: [-16, 0] })
  // @ts-expect-error a misspelt option
  animate({ targets: one, opacity: [0, 1], durration: 300 })
  // @ts-expect-error a misspelt property
  animate({ targets: one, opactiy: [0, 1] })
  // @ts-expect-error a misspelt key of a property's own
  animate({ targets: one, translateY: { form: -24 } })
  // @ts-expect-error no targets
  animate({ opacity: [0, 1] })
  // @ts-expect-error a number is nothing to move
  animate({ targets: 3, opacity: [0, 1] })
}

const importsAnime = (source: string): boolean => /(\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])animejs(\/[^'"`]*)?\2/.test(source)
const isTestFile = (name: string): boolean => /\.test(-d)?\.tsx?$/.test(name)

it.each([
  "import { animate } from 'animejs'",
  'import { animate } from "animejs"',
  "export * from 'animejs/animation'",
  "const anime = await import('animejs')",
  'const anime = await import( "animejs/utils" )',
  "import 'animejs'",
  'const anime = require("animejs")'
])('tells an import of anime.js: %s', (source) => {
  expect(importsAnime(source)).toBe(true)
})

it.each(["import { animate } from './motion'", "// anime.js's `animate`", "const name = 'animejs'", "import { one } from 'animejs-of-another'"])('takes nothing else for one: %s', (source) => {
  expect(importsAnime(source)).toBe(false)
})

it('knows a test by its name, whichever kind', () => {
  expect(['motion.test.ts', 'kit.test.tsx', 'motion.test-d.ts', 'a.test-d.tsx'].filter(isTestFile)).toHaveLength(4)
  expect(['motion.ts', 'test.ts', 'underTest.ts', 'latest.tsx'].filter(isTestFile)).toEqual([])
})

it('is the one file of the window that imports anime.js', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(dir, one.name)) : [join(dir, one.name)]))
  const sources = files(__dirname).filter((file) => /\.tsx?$/.test(file) && !isTestFile(file))
  expect(sources.filter((file) => importsAnime(readFileSync(file, 'utf8'))).map((file) => relative(__dirname, file))).toEqual(['motion.ts'])
})
