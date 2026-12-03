import { expect, test } from '@playwright/test'
import { SURFACE } from '../src/main/frame'
import { barName, openFolder, readConfig } from './helpers'
import { launch, tempProject } from './launch'

test('the bar’s one button goes round system, light and dark, before a project and in one, and the setting is saved', async () => {
  const { app, page, config } = await launch()
  try {
    // The driver otherwise holds the page's `prefers-color-scheme` at light.
    await page.emulateMedia({ colorScheme: null })
    const toggle = page.getByRole('button', { name: /^Theme: / })
    const ground = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const rgb = (hex: string): string => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
    await expect(toggle).toHaveAccessibleName('Theme: system. Switch to light')
    await toggle.click()
    await expect(toggle).toHaveAccessibleName('Theme: light. Switch to dark')
    await expect.poll(ground).toBe(rgb(SURFACE.light))
    await toggle.click()
    await expect(toggle).toHaveAccessibleName('Theme: dark. Switch to system')
    await expect.poll(ground).toBe(rgb(SURFACE.dark))
    await expect.poll(() => (readConfig(config) as { theme?: string } | null)?.theme).toBe('dark')
    await openFolder(page, tempProject())
    await expect(barName(page)).toBeVisible()
    await expect(toggle).toHaveAccessibleName('Theme: dark. Switch to system')
    await toggle.click()
    await expect(toggle).toHaveAccessibleName('Theme: system. Switch to light')
    await expect.poll(() => (readConfig(config) as { theme?: string } | null)?.theme).toBe('system')
  } finally {
    await app.close()
  }
})

// A state is read from the element, never from a class: each on a plain element, as a toolkit writes it, in both themes.
test('the kit’s classes dress each state of a plain element, light and dark', async () => {
  const { app, page } = await launch()
  try {
    // The driver otherwise holds the page's `prefers-color-scheme` at light.
    await page.emulateMedia({ colorScheme: null })
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((theme) => window.molda.theme.set(theme), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      await page.evaluate(() => {
        document.querySelector('#kit-states')?.remove()
        const root = document.body.appendChild(document.createElement('div'))
        root.id = 'kit-states'
        // Over the window's own page, so that a click and the keys reach them.
        root.style.cssText = 'position: fixed; inset: 0; z-index: 9999; display: grid; gap: 8px; align-content: start; justify-items: start; background: var(--surface)'
        root.innerHTML = `
          <button id="k-off" class="molda-button" disabled>x</button>
          <button id="k-pressed" class="molda-button molda-button-quiet" aria-pressed="true">x</button>
          <button id="k-pressed-accent" class="molda-button molda-button-accent" aria-pressed="true">x</button>
          <button id="k-not-pressed" class="molda-button" aria-pressed="false">x</button>
          <div class="molda-tabs" role="tablist">
            <button id="k-tab-on" class="molda-tab" role="tab" aria-selected="true">x</button>
            <button id="k-tab-off" class="molda-tab" role="tab" aria-selected="false" disabled>x</button>
          </div>
          <input id="k-wrong" class="molda-field" aria-invalid="true">
          <input id="k-right" class="molda-field" aria-invalid="false">
          <select id="k-select" class="molda-field" disabled><option>x</option></select>
          <textarea id="k-text" class="molda-field"></textarea>
          <button id="k-first" class="molda-button">first</button>
          <button id="k-second" class="molda-button">second</button>`
      })
      const read = await page.evaluate(() => {
        const token = (name: string): string => {
          const probe = document.body.appendChild(document.createElement('i'))
          probe.style.color = `var(${name})`
          const colour = getComputedStyle(probe).color
          probe.remove()
          return colour
        }
        const of = (id: string): CSSStyleDeclaration => getComputedStyle(document.getElementById(id)!)
        return {
          token: Object.fromEntries(['--ink', '--surface', '--raised', '--fail', '--line-2'].map((name) => [name, token(name)])),
          dim: ['k-off', 'k-tab-off', 'k-select'].map((id) => of(id).opacity),
          pressed: ['k-pressed', 'k-pressed-accent', 'k-tab-on'].map((id) => [of(id).backgroundColor, of(id).color]),
          notPressed: [of('k-not-pressed').backgroundColor, of('k-not-pressed').color],
          wrong: [of('k-wrong').borderTopColor, of('k-wrong').boxShadow],
          right: [of('k-right').borderTopColor, of('k-right').boxShadow]
        }
      })
      const of = read.token
      expect([theme, read.dim]).toEqual([theme, ['0.5', '0.5', '0.5']])
      expect([theme, read.pressed]).toEqual([theme, Array(3).fill([of['--ink'], of['--surface']])])
      expect(read.notPressed).toEqual([of['--raised'], of['--ink']])
      expect(read.wrong[0]).toBe(of['--fail'])
      expect(read.wrong[1]).toContain(of['--fail'])
      expect(read.right).toEqual([of['--line-2'], 'none'])
      // The ring where the keys are, which a button, a field and a tab all show.
      await page.locator('#k-first').focus()
      await page.keyboard.press('Tab')
      for (const id of ['k-second', 'k-text', 'k-tab-on']) {
        if (id !== 'k-second') {
          await page.locator(`#${id}`).focus()
          await page.keyboard.press('Shift+Tab')
          await page.keyboard.press('Tab')
        }
        const ring = await page.evaluate((id) => {
          const style = getComputedStyle(document.getElementById(id)!)
          return [document.activeElement?.id, style.outlineStyle, style.outlineWidth, style.outlineColor]
        }, id)
        expect([theme, ...ring]).toEqual([theme, id, 'solid', '2px', of['--ink']])
      }
    }
  } finally {
    await app.close()
  }
})

// What a toolkit's UI or a page of the app gets by writing the class alone, with no component of the kit's.
test('the kit’s classes dress a plain element', async () => {
  const { app, page } = await launch()
  try {
    const styles = await page.evaluate(() => {
      const made = (tag: string, classes: string, attributes: Record<string, string> = {}): CSSStyleDeclaration => {
        const element = document.createElement(tag)
        element.className = classes
        for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
        element.textContent = 'x'
        document.body.append(element)
        return getComputedStyle(element)
      }
      const token = (name: string): string => {
        const probe = made('div', '')
        const element = document.body.lastElementChild as HTMLElement
        element.style.color = `var(${name})`
        const colour = probe.color
        element.remove()
        return colour
      }
      const pick = (of: CSSStyleDeclaration): string[] => [of.borderTopLeftRadius, of.backgroundColor, of.color]
      return {
        button: pick(made('button', 'molda-button')),
        accent: pick(made('button', 'molda-button molda-button-accent')),
        chip: pick(made('span', 'molda-chip')),
        field: pick(made('input', 'molda-field')),
        tab: pick(made('button', 'molda-tab', { 'aria-selected': 'true' })),
        tag: pick(made('div', 'molda-tag')),
        token: Object.fromEntries(['--accent', '--on-accent', '--raised', '--sunk', '--ink', '--ink-2', '--surface'].map((name) => [name, token(name)]))
      }
    })
    const of = styles.token
    expect(styles.button).toEqual(['999px', of['--raised'], of['--ink']])
    expect(styles.accent).toEqual(['999px', of['--accent'], of['--on-accent']])
    expect(styles.chip).toEqual(['999px', of['--sunk'], of['--ink-2']])
    expect(styles.field).toEqual(['10px', of['--raised'], of['--ink']])
    expect(styles.tab).toEqual(['999px', of['--ink'], of['--surface']])
    expect(styles.tag.slice(0, 2)).toEqual(['20px', of['--raised']])
  } finally {
    await app.close()
  }
})
