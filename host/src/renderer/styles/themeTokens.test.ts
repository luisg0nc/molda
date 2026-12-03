import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { THEME_TOKENS } from '@molda/sdk/ui'
import { describe, expect, it } from 'vitest'

// The tokens the SDK promises a toolkit's UI (`THEME_TOKENS`) are held to tokens.css here. What they read at is
// `shared/contrast.test.ts`'s.

const TOKENS = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const [lightBlock = '', darkBlock = ''] = TOKENS.split('@media (prefers-color-scheme: dark)')
const declared = (block: string): string[] => [...block.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!)
// The dark block says only what differs: what it leaves out is the light one's.
const THEMES = { light: declared(lightBlock), dark: [...declared(lightBlock), ...declared(darkBlock)] }

describe('the tokens a toolkit may use', () => {
  // The list itself is the SDK's own test's. The window's tokens are more than it promises.
  it.each(Object.entries(THEMES))('are all among the window’s in the %s theme', (_theme, names) => {
    expect(THEME_TOKENS.filter((token) => !names.includes(token))).toEqual([])
  })

  it('are declared for dark only where light declares them too', () => {
    expect(declared(darkBlock).filter((name) => !declared(lightBlock).includes(name))).toEqual([])
  })
})
