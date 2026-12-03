import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { KIT_CLASSES } from '@molda/sdk/ui'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button } from './Button'
import { Chip } from './Chip'
import { Field } from './Field'
import { Pegboard } from './Pegboard'
import { Tabs } from './Tabs'

describe('Button', () => {
  it('is a button that submits nothing, drawn as a line unless it says', () => {
    expect(renderToStaticMarkup(<Button>Go</Button>)).toBe('<button type="button" class="molda-button molda-button-line">Go</button>')
  })

  it.each(['ink', 'line', 'accent', 'quiet'] as const)('has the %s variant', (variant) => {
    expect(renderToStaticMarkup(<Button variant={variant}>Go</Button>)).toContain(`class="molda-button molda-button-${variant}"`)
  })

  it('takes what a button takes', () => {
    expect(renderToStaticMarkup(<Button type="submit" className="mine" disabled>Go</Button>)).toBe('<button type="submit" class="molda-button molda-button-line mine" disabled="">Go</button>')
  })
})

describe('Chip', () => {
  it('is a few words in a pill', () => {
    expect(renderToStaticMarkup(<Chip className="mine">Three</Chip>)).toBe('<span class="molda-chip mine">Three</span>')
  })
})

describe('Field', () => {
  it('is an input', () => {
    expect(renderToStaticMarkup(<Field aria-label="Name" />)).toBe('<input class="molda-field" aria-label="Name"/>')
  })

  it('with a label, is inside it, which names it', () => {
    expect(renderToStaticMarkup(<Field label="Name" className="mine" />)).toBe('<label class="molda-field-label"><span>Name</span><input class="molda-field mine"/></label>')
  })
})

describe('Tabs', () => {
  const drawn = renderToStaticMarkup(
    <Tabs label="Views" tabs={[{ id: 'a', name: 'First' }, { id: 'b', name: 'Second' }]} current="b" onSelect={() => {}} />
  )

  it('is a list of tabs under its name', () => {
    expect(drawn).toContain('<div class="molda-tabs" role="tablist" aria-label="Views">')
  })

  it('has one tab selected, which alone is in the order of the Tab key', () => {
    expect(drawn).toContain('<button type="button" class="molda-tab" role="tab" aria-selected="false" tabindex="-1">First</button>')
    expect(drawn).toContain('<button type="button" class="molda-tab" role="tab" aria-selected="true" tabindex="0">Second</button>')
  })
})

describe('Pegboard', () => {
  it('is the ground with its dots, under what is hung on it', () => {
    expect(renderToStaticMarkup(<Pegboard className="mine">On it</Pegboard>)).toBe('<div class="molda-pegboard mine">On it</div>')
  })
})

// The kit's classes are for whoever writes plain elements too, a toolkit's UI among them: nothing hashed, one prefix.
describe('kit.css', () => {
  const css = readFileSync(resolve(__dirname, 'kit.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  /** The bodies of the rules whose list of selectors has this one. */
  const rules = (selector: string): string[] =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((one) => one.trim() === selector)).map((m) => m[2]!)

  it('names plain classes that start with molda-', () => {
    const classes = [...new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!))]
    expect(classes.filter((one) => !one.startsWith('molda-'))).toEqual([])
    for (const one of ['molda-button', 'molda-button-ink', 'molda-button-line', 'molda-button-accent', 'molda-button-quiet', 'molda-chip', 'molda-field', 'molda-field-label', 'molda-tabs', 'molda-tab', 'molda-tag', 'molda-tag-waiting', 'molda-tag-failed']) {
      expect(classes).toContain(one)
    }
  })

  it('draws no pin and no hole on a card: one that waits has the accent as a fill down its edge, and nothing above it', () => {
    expect(css).not.toMatch(/molda-pin|radial-gradient/)
    expect(rules('.molda-tag::before')).toEqual([])
    expect(rules('.molda-tag:has(> .molda-pin)')).toEqual([])
    const edge = rules('.molda-tag-waiting::after').join(';')
    expect(edge).toMatch(/left:\s*0\b/)
    expect(edge).toMatch(/background:\s*var\(--accent\)/)
    expect(rules('.molda-tag-waiting')).toEqual([])
  })

  it('has a rule of its own for each class the SDK promises', () => {
    // A rule of the element's own, or of a part of it: a waiting tag is drawn by the bar down its edge.
    for (const one of KIT_CLASSES) expect([one, rules(`.${one}`).length + rules(`.${one}::after`).length > 0]).toEqual([one, true])
  })

  it('has a rule for each class of its own that the SDK promises no toolkit', () => {
    for (const one of ['molda-button-accent', 'molda-chip', 'molda-tabs', 'molda-tab', 'molda-tag', 'molda-tag-waiting', 'molda-tag-failed']) {
      expect([one, rules(`.${one}`).length + rules(`.${one}::after`).length > 0]).toEqual([one, true])
    }
  })

  // A state comes from the element, never from another class.
  it.each([
    ['.molda-button:disabled'], ['.molda-field:disabled'], ['.molda-tab:disabled'],
    ['.molda-button:focus-visible'], ['.molda-field:focus-visible'], ['.molda-tab:focus-visible'],
    [".molda-button[aria-pressed='true']"], [".molda-tab[aria-selected='true']"], [".molda-field[aria-invalid]:not([aria-invalid='false'])"]
  ])('styles the state %s', (selector) => {
    expect(rules(selector).length).toBeGreaterThan(0)
  })

  // A pressed button is filled like a chosen tab: the accent is the signal for what wants the person, which this is not.
  it('fills a pressed button with ink, over its variant and its hover', () => {
    const [body] = rules(".molda-button[aria-pressed='true']")
    expect(body).toMatch(/background:\s*var\(--ink\)/)
    expect(body).toMatch(/color:\s*var\(--surface\)/)
    expect(css.indexOf(".molda-button[aria-pressed='true']")).toBeGreaterThan(css.indexOf('.molda-button-accent:hover'))
  })

  it('is plain CSS, with no module of its own', () => {
    expect(readdirSync(__dirname).filter((name) => name.endsWith('.css'))).toEqual(['kit.css'])
  })
})
