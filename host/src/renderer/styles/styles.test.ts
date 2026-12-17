import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NARROW_AT } from '../../shared/chatWidth'
import { contrast } from '../../shared/contrast'

// What the stylesheets are held to beyond their tokens' contrasts (`shared/contrast.test.ts`).

const read = (name: string): string => readFileSync(resolve(__dirname, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The custom properties a sheet declares. */
const declared = (css: string): string[] => [...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!)

/** CSS's named colours. `transparent` and `currentColor` are none: neither is a colour of the sheet's own. */
const NAMED = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
  cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray
  darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
  firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
  hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
  midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
  rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
  slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/)
)

/** What each declaration of a sheet is given, its strings left out. A selector is none: it ends where a block opens. */
const values = (css: string): string[] =>
  [...css.replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/(?<=[{;]\s*)[-a-zA-Z0-9]+\s*:([^;{}]*)(?=[;}])/g)].map((m) => m[1]!)

/** What a sheet says of colour in its own words: a hex, a function of numbers, or a name. */
const ownColours = (css: string): string[] => [
  ...(css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) ?? []),
  // A whole word: no part of a longer one, of a custom property's name or of a function's.
  ...values(css).flatMap((value) => (value.match(/(?<![-\w.])[a-zA-Z]+(?![-\w(])/g) ?? []).filter((word) => NAMED.has(word.toLowerCase())))
]

/** Where a sheet sets the accent on text or on a thin line. */
const accentOffFill = (css: string): string[] => [
  ...(css.match(/(?<![-a-z])((caret|accent)-)?color\s*:[^;}]*var\(--accent[^;}]*/g) ?? []),
  ...(css.match(/(border|outline|stroke|text-decoration)[a-z-]*\s*:[^;}]*var\(--accent[^;}]*/g) ?? []),
  // A shadow is how a ring or an underline of no width of its own is drawn. The soft accent is a tint, not the accent.
  ...(css.match(/box-shadow\s*:[^;}]*var\(--accent\s*[,)][^;}]*/g) ?? [])
]

// The checks themselves, each held to what it has to catch and to what it has to let be.
describe('what the stylesheets are checked for', () => {
  it.each(['.a { --ink-2: red }', '.a { --pin-3b:1px }', ':root{--x1: 0}'])('finds a property declared, digits in its name: %s', (css) => {
    expect(declared(css)).toHaveLength(1)
  })

  it('takes no use of a property for a declaration of it', () => {
    expect(declared('.a { color: var(--ink-2, var(--ink)) }')).toEqual([])
  })

  it.each([
    '.a { color: white }',
    '.a { background: Black }',
    '.a{border:1px solid red}',
    '.a { box-shadow: 0 0 0 1px rebeccapurple, var(--shadow-tag) }',
    '.a { background: linear-gradient(white, var(--raised)) }',
    '@media (max-width: 9px) { .a { fill: tomato; } }',
    '.a { color: #fff }',
    '.a { color: rgb(0 0 0) }'
  ])('finds a colour of a sheet’s own: %s', (css) => {
    expect(ownColours(css)).toHaveLength(1)
  })

  it.each([
    '.a { color: currentColor; background: transparent }',
    '.a { white-space: pre; color: var(--ink) }',
    '.red:hover .gold, .tan:focus { color: var(--ink) }',
    '@media (hover: hover) { .snow:hover { display: none } }',
    '.a { font-family: "Black Sans", var(--font-ui); content: "red" }',
    '.a { width: calc(tan(45deg) * 1px); animation-name: fade-in-red }',
    '.a { background: var(--accent-soft); outline-color: var(--ink) }'
  ])('takes no other word for one: %s', (css) => {
    expect(ownColours(css)).toEqual([])
  })

  it.each([
    '.a { color: var(--accent) }',
    '.a { border-top: 2px solid var(--accent) }',
    '.a { caret-color: var(--accent) }',
    '.a { accent-color: var(--accent) }',
    '.a { box-shadow: 0 0 0 2px var(--accent) }',
    '.a { box-shadow: var(--shadow-tag), inset 0 -2px 0 var(--accent); }',
    '.a {\n  box-shadow:\n    0 0 0 1px var(--line),\n    0 0 0 2px var(--accent, var(--ink));\n}'
  ])('finds the accent on text or a thin line: %s', (css) => {
    expect(accentOffFill(css)).toHaveLength(1)
  })

  // The soft accent round what the accent fills is a halo of its tint, and no line of the accent.
  it.each([
    '.a { background: var(--accent); background-color: var(--accent); fill: var(--accent) }',
    '.a { box-shadow: 0 0 0 3px var(--accent-soft) }',
    '.a { caret-color: var(--ink); accent-color: var(--ink); color: var(--on-accent) }'
  ])('lets the accent fill: %s', (css) => {
    expect(accentOffFill(css)).toEqual([])
  })
})
/** The kit's, which lives with its components. */
const KIT = '../ui/kit/kit.css'
/** The resets, the kit, and one for each area, in the order they are loaded. */
const SHEETS = ['base.css', KIT, 'frame.css', 'chat.css', 'rooms.css', 'shelf.css', 'map.css', 'item.css', 'bench.css', 'brief.css', 'export.css']
const TOKENS = [
  '--accent', '--accent-soft', '--axis-x', '--axis-y', '--axis-z', '--dot', '--fail', '--font-mono', '--font-name', '--font-ui', '--grid', '--ground', '--ink', '--ink-2',
  '--line', '--line-2', '--muted', '--ok', '--on-accent', '--radius', '--radius-control', '--raised',
  '--shadow-tag', '--steel', '--steel-edge', '--sunk', '--surface', '--warn'
]
/** Set by code on the element that uses it, or on one above it (`ui/Popover.tsx`, `ui/ProjectScreen.tsx`, `ui/map/MapBoard.tsx`). */
const FROM_CODE = ['--stem', '--chat-width', '--panels-width', '--zoom']

// The SDK promises this to a toolkit (`THEME_TOKENS`' comment in `@molda/sdk/ui`), so a change of a colour that breaks
// it breaks the contract. `shared/contrast.test.ts` holds the window to more, which it may change; this it may not.
describe('the contrast the SDK promises a toolkit', () => {
  const [light = '', dark = ''] = read('tokens.css').split('@media (prefers-color-scheme: dark)')
  const valuesOf = (block: string): Record<string, string> =>
    Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
  // The dark block says only what differs: the rest is the light one's.
  const themes = { light: valuesOf(light), dark: { ...valuesOf(light), ...valuesOf(dark) } }

  it.each(
    Object.keys(themes).flatMap((theme) =>
      ['--ink', '--ink-2', '--muted', '--ok', '--warn', '--fail'].flatMap((text) =>
        ['--surface', '--raised'].map((on) => [theme as keyof typeof themes, text, on] as const)
      )
    )
  )('in the %s theme, %s reads on %s at 4.5:1', (theme, text, on) => {
    expect(contrast(themes[theme][text]!, themes[theme][on]!)).toBeGreaterThanOrEqual(4.5)
  })

  it('reads two themes that differ', () => {
    expect(themes.dark['--surface']).not.toBe(themes.light['--surface'])
  })
})

describe('the stylesheets', () => {
  it('are the tokens and one for each area, each of them loaded, in that order', () => {
    expect(readdirSync(__dirname).filter((f) => f.endsWith('.css')).sort()).toEqual([...SHEETS.filter((one) => one !== KIT), 'tokens.css'].sort())
    const main = readFileSync(resolve(__dirname, '../main.tsx'), 'utf8')
    const at = ['tokens.css', ...SHEETS].map((sheet) => main.indexOf(sheet === KIT ? "'./ui/kit/kit.css'" : `'./styles/${sheet}'`))
    expect(at.every((one) => one >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  it('declare the tokens and no other in tokens.css', () => {
    expect([...new Set([...read('tokens.css').matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]))].sort()).toEqual(TOKENS)
  })

  // A toolkit's UI reads a token when the desktop's `prefers-color-scheme` changes: that has to be the only thing
  // that changes one. No attribute or class of the window's does.
  it('change a token only by prefers-color-scheme on :root', () => {
    const css = read('tokens.css')
    expect([...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim())).toEqual([':root', '@media (prefers-color-scheme: dark)', ':root'])
    for (const name of SHEETS) expect(read(name)).not.toMatch(/data-theme/)
  })

  it("narrow an item's columns in the windows where the chat is narrow", () => {
    expect(read('item.css')).toContain(`@media (max-width: ${NARROW_AT}px)`)
  })

  it.each(SHEETS)('%s is written against the tokens, with no colour of its own', (name) => {
    const css = read(name)
    expect([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!).filter((v) => !TOKENS.includes(v) && !FROM_CODE.includes(v))).toEqual([])
    expect(ownColours(css)).toEqual([])
    expect(declared(css)).toEqual([])
  })

  // The accent is a signal yellow: on a light surface it reads neither as text nor as a thin line.
  it.each(SHEETS)('%s uses the accent as a fill only', (name) => {
    expect(accentOffFill(read(name))).toEqual([])
  })

  it('style no class of a room’s that nothing uses', () => {
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((one) =>
        one.isDirectory() ? sources(resolve(dir, one.name)) : /(?<!\.test)\.tsx?$/.test(one.name) ? [readFileSync(resolve(dir, one.name), 'utf8')] : []
      )
    const window = sources(resolve(__dirname, '..')).join('\n')
    const styled = [...new Set([...read('rooms.css').matchAll(/\.(room(?:-[a-z0-9-]+)?)(?![\w-])/g)].map((m) => m[1]!))]
    expect(styled.length).toBeGreaterThan(0)
    expect(styled.filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(window))).toEqual([])
  })

  it('animate nothing without end: a dot that pulses for ever keeps a window drawing that nobody looks at', () => {
    for (const name of SHEETS) expect(read(name)).not.toMatch(/\binfinite\b/)
  })

  // The bar is the window's drag region, and `app-region` reaches what is drawn inside it: a card that is rendered in
  // the bar, as "Rename"'s is, would be dragged by too, and the window would take every press on it. What floats may
  // also lie over the bar from elsewhere. `e2e/titleBar.spec.ts` holds what the window computes.
  const rules = (css: string): Array<[string[], string]> => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.split(',').map((one) => one.trim()), m[2]!])

  it('keep every popover, the title bar’s too, out of the window’s drag region', () => {
    const said = rules(read('frame.css')).filter(([selectors]) => selectors.includes('.popover'))
    expect(said.some(([, block]) => /-webkit-app-region:\s*no-drag/.test(block))).toBe(true)
  })

  // The two other layers over the whole window, which are no popovers: the sheet of keys and a chat's picture, large.
  it.each([
    ['item.css', '.view-keys-layer'],
    ['chat.css', '.chat-picture-large']
  ])('keep what covers the window out of its drag region: %s %s', (sheet, selector) => {
    const said = rules(read(sheet)).filter(([selectors]) => selectors.includes(selector))
    expect(said.some(([, block]) => /-webkit-app-region:\s*no-drag/.test(block))).toBe(true)
  })

  // A drag region hears no pointer, so what only a tooltip says would never show there.
  it('keep the project’s name in the bar out of the drag region: its tooltip is the folder', () => {
    const said = rules(read('frame.css')).filter(([selectors]) => selectors.some((one) => /\.title-project$/.test(one)))
    expect(said.some(([, block]) => /-webkit-app-region:\s*no-drag/.test(block))).toBe(true)
  })

  it('make nothing but the title bar a drag region', () => {
    const dragged = SHEETS.flatMap((name) => rules(read(name)).filter(([, block]) => /app-region:\s*drag/.test(block)).flatMap(([selectors]) => selectors))
    expect(dragged).toEqual(['.title-row'])
  })

  // The leaf's head and action row stay in view; a long row of buttons scrolls inside itself, not over the words.
  it('cap the leaf’s row of actions, which scrolls inside itself', () => {
    const said = rules(read('shelf.css')).filter(([selectors]) => selectors.includes('.shelf-leaf-act'))
    const block = said.map(([, one]) => one).join(';')
    expect(block).toMatch(/max-height:\s*min\(132px,\s*30vh\)/)
    expect(block).toMatch(/overflow-y:\s*auto/)
    expect(rules(read('shelf.css')).some(([selectors, one]) => selectors.includes('.shelf-leaf-top') && /position:\s*sticky/.test(one))).toBe(true)
  })

  it('ask nothing of another computer', () => {
    for (const name of ['tokens.css', ...SHEETS]) expect(read(name)).not.toMatch(/https?:|url\(|@import/)
  })
})
