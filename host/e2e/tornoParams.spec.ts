// torno's Parameters panel in the real window (`pnpm build` first): a fixed grid with one line for each field, at every
// width of the panels' column, and nothing past the panel's edges. It reads the DOM alone. The engine is its stand-in,
// so no Python runs; the agent is never run, the window is never shown, and no screenshot is taken.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsToolkits } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const TORNO = resolve(__dirname, '../../toolkits/torno')

const LONG = 'clearance_between_the_inner_wall_and_the_outer_wall_of_the_lower_tray'

/** The model's fields, as the stand-in is told them: each over those of a float with no range and no comment. */
const NUMBERS = [
  { name: 'along_arm', doc: 'assumed: not given' },
  { name: 'floor_wall', default: 112.45, doc: 'brief: the floor and the walls' },
  { name: 'corner_r', default: 3.5, metadata: { min: 0, max: 8 }, doc: 'person: how round the corners are, which is a long comment that has more to say than a narrow column has room for' },
  { name: 'board_hole_inset', doc: 'datasheet board-drawing.pdf: from the edge' },
  { name: 'grip_tilt', default: 15, unit: 'deg', doc: 'derived: from the arm' },
  { name: 'screw_count', type: 'int', editable: 'int', default: 4, doc: 'M12: as marked' },
  { name: 'fill', default: 50, unit: '%', doc: null },
  { name: LONG, doc: 'assumed: not given' }
]
const OTHERS = [
  { name: 'has_lid', type: 'bool', editable: 'bool', default: true, doc: 'brief: asked for' },
  { name: 'corner', type: 'str', editable: 'choice', default: 'chamfered', choices: ['round', 'chamfered'], doc: null },
  { name: 'label', type: 'str', editable: null, default: 'a tray for the small things', doc: null },
  { name: 'half_width', editable: null, literal: false, default: 21.25, doc: 'derived: half of the width' },
  { name: 'pedal', type: 'Pedal', editable: null, literal: false, default: null, doc: null }
]
const FIELDS = [...NUMBERS, ...OTHERS]

/** The widths the person may give the column of panels, with the least, the default and the most of them. */
const WIDTHS = [180, 236, 300, 480]

/**
 * The widths of the source and value columns, and the size of a name, at each of those: the whole grid from 270 px of
 * panel on, a tighter one with smaller type under it (the panel is 67 px narrower than its column), and the tightest in
 * the least column, whose 113 px have to leave the names some room.
 */
const GRID: Record<number, [source: number, value: number, name: string]> = {
  180: [28, 52, '10.5px'],
  236: [46, 60, '10.5px'],
  300: [46, 60, '10.5px'],
  480: [50, 66, '11px']
}

async function opened(): Promise<{ app: Awaited<ReturnType<typeof launch>>['app']; page: Page; panel: Locator }> {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TORNO_KERNEL: join(TORNO, 'test', 'fake-kernel.mjs') } })
  const call = await calls(app, page)
  expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
  writeFileSync(join(dir, 'box', 'box.py'), `# stand-in: fine\n# stand-in-params: ${JSON.stringify(FIELDS)}\n`)
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
  const panel = page.getByRole('region', { name: 'Item box' }).getByRole('region', { name: 'Parameters', exact: true })
  await expect(panel.locator('[data-param]')).toHaveCount(FIELDS.length, { timeout: 30_000 })
  return { app, page, panel }
}

/** The column of panels made this wide, as a drag of its handle leaves it. */
const widen = (page: Page, width: number): Promise<void> =>
  page.locator('.item-panels').evaluate((el, to) => void ((el as HTMLElement).style.width = `${to}px`), width)

/**
 * How every row of the panel is drawn: its line's three cells (name, source, value), and what reaches past the edges of
 * the panel or of its own line. A box that cuts its words with an ellipsis is inside; its words are not boxes.
 */
const measured = (panel: Locator) =>
  panel.evaluate((region) => {
    const body = region.querySelector('.item-panel-body') ?? region
    const board = region.closest('.item-panels-board') as HTMLElement
    const root = body.querySelector('.torno-params') as HTMLElement
    const edge = root.getBoundingClientRect()
    const past: string[] = []
    for (const one of root.querySelectorAll('*')) {
      const box = one.getBoundingClientRect()
      // A choice's options have no box of their own to speak of, and the engine's inner parts of a control are its own.
      if (box.width === 0 || one.tagName === 'OPTION' || one.closest('svg')) continue
      if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) past.push(`${one.tagName}.${one.className} ${Math.round(box.left - edge.left)}..${Math.round(box.right - edge.left)} of ${Math.round(edge.width)}`)
    }
    const rows = [...root.querySelectorAll('[data-param]')].map((row) => {
      const line = row.querySelector('.torno-param-line') as HTMLElement
      const cells = [...line.children].filter((one) => getComputedStyle(one).display !== 'none') as HTMLElement[]
      const boxes = cells.map((one) => one.getBoundingClientRect())
      const of = (selector: string) => (line.querySelector(selector) as HTMLElement).getBoundingClientRect()
      const name = of('.torno-param-name')
      const source = of('.torno-param-source')
      const value = of('.torno-param-value')
      return {
        name: row.getAttribute('data-param')!,
        height: line.getBoundingClientRect().height,
        /** Whether every cell shares some height with every other, so that they stand on one line. */
        oneLine: Math.max(...boxes.map((one) => one.top)) < Math.min(...boxes.map((one) => one.bottom)),
        /** Whether each cell starts after the one before it ends. */
        inOrder: boxes.every((one, i) => i === 0 || one.left >= boxes[i - 1]!.right - 0.5),
        nameWidth: name.width,
        nameSize: getComputedStyle(line.querySelector('.torno-param-name') as HTMLElement).fontSize,
        source: [Math.round(source.left - edge.left), Math.round(source.width)],
        value: [Math.round(value.left - edge.left), Math.round(value.width), Math.round(value.height)],
        comment: comment(),
        field: field()
      }
      /** A number's field: its box's edge, the typed number's own, its spinners, and how the unit stands inside. */
      function field(): null | { edge: string[]; spinners: string; inside: boolean; numberCut: boolean; unit: string | null } {
        const input = line.querySelector('input[type=number]') as HTMLInputElement | null
        if (!input) return null
        const around = line.querySelector('.torno-param-value') as HTMLElement
        const unit = around.querySelector('.torno-param-unit') as HTMLElement | null
        const held = [input, ...(unit ? [unit] : [])].map((one) => one.getBoundingClientRect())
        // A number input says nothing of what it cuts off, so its words are measured in its own face.
        const ink = document.createElement('canvas').getContext('2d')!
        const face = getComputedStyle(input)
        ink.font = `${face.fontSize} ${face.fontFamily}`
        const room = input.clientWidth - parseFloat(face.paddingLeft) - parseFloat(face.paddingRight)
        return {
          edge: [getComputedStyle(around).borderTopWidth, face.borderTopWidth],
          spinners: face.appearance,
          inside: held.every((one) => one.left >= value.left - 0.5 && one.right <= value.right + 0.5) && (held.length === 1 || held[1]!.left >= held[0]!.right - 0.5),
          numberCut: ink.measureText(input.value).width > room + 0.5,
          unit: unit && unit.scrollWidth <= Math.ceil(unit.getBoundingClientRect().width) ? unit.textContent : null
        }
      }
      /** The comment beside the name: null where it is not shown. */
      function comment(): null | { words: string; afterName: boolean; cut: string } {
        const said = line.querySelector('.torno-param-doc') as HTMLElement | null
        if (!said || getComputedStyle(said).display === 'none') return null
        return { words: said.textContent ?? '', afterName: said.getBoundingClientRect().left >= name.right - 0.5, cut: getComputedStyle(said).textOverflow }
      }
    })
    return {
      width: Math.round(edge.width),
      sideways: [root.scrollWidth - root.clientWidth, (body as HTMLElement).scrollWidth - (body as HTMLElement).clientWidth, board.scrollWidth - board.clientWidth],
      past,
      rows
    }
  })

const only = <T>(all: T[]): T[] => [...new Map(all.map((one) => [JSON.stringify(one), one])).values()]

test('every field is one line of a fixed grid at every width of the column, and nothing overflows', async () => {
  test.setTimeout(120_000)
  const { app, page, panel } = await opened()
  try {
    for (const width of WIDTHS) {
      await widen(page, width)
      const at = `at ${width}`
      await expect.poll(async () => (await measured(panel)).width, { message: at }).toBeLessThan(width)
      const { sideways, past, rows } = await measured(panel)
      expect(sideways, at).toEqual([0, 0, 0])
      expect(past, at).toEqual([])
      expect(rows.filter((row) => !row.oneLine || !row.inOrder || row.height > 28).map((row) => `${row.name} ${row.height}`), at).toEqual([])
      // One grid for all: every source word starts at one place and is as wide as every other, and so is every value.
      expect(only(rows.map((row) => row.source)), at).toHaveLength(1)
      expect(only(rows.map((row) => row.value.slice(0, 2))), at).toHaveLength(1)
      expect(only(rows.map((row) => [row.source[1], row.value[1], row.nameSize])), at).toEqual([GRID[width]])
      expect(Math.min(...rows.map((row) => row.nameWidth)), at).toBeGreaterThan(20)
      // A number's field is one compact box, with no spinners, that holds the number and its unit.
      const numbers = rows.filter((row) => row.field !== null)
      expect(numbers, at).toHaveLength(NUMBERS.length)
      expect(only(numbers.map((row) => [row.value[2], row.field!.edge, row.field!.spinners, row.field!.inside, row.field!.numberCut])), at).toEqual([[21, ['1px', '0px'], 'textfield', true, false]])
      expect(Object.fromEntries(numbers.map((row) => [row.name, row.field!.unit])), at).toMatchObject({ floor_wall: 'mm', grip_tilt: '°', screw_count: null, fill: '%' })
      // From 360 px of panel on, each comment stands beside its name, which takes at most 150 px.
      const corner = rows.find((row) => row.name === 'corner_r')!
      if (width < 427) expect(only(rows.map((row) => row.comment)), at).toEqual([null])
      else {
        expect(corner.comment, at).toEqual({ words: NUMBERS[2]!.doc, afterName: true, cut: 'ellipsis' })
        expect(Math.max(...rows.map((row) => row.nameWidth)), at).toBeLessThanOrEqual(150)
      }
      console.log(`column ${width}: panel ${(await measured(panel)).width}, name ${Math.round(rows.at(-1)!.nameWidth)}, source ${rows[0]!.source[1]}, value ${rows[0]!.value[1]}x${rows[0]!.value[2]}`)
    }
  } finally {
    await app.close()
  }
})

test('a value worked out in the model reads = and the value in the box of a value, and = alone with none', async () => {
  test.setTimeout(120_000)
  const { app, page, panel } = await opened()
  try {
    for (const width of WIDTHS) {
      await widen(page, width)
      const box = (name: string) => panel.locator(`[data-param="${name}"] .torno-param-value`)
      await expect(box('half_width'), `at ${width}`).toHaveText('=21.25mm')
      await expect(box('pedal'), `at ${width}`).toHaveText('=')
      await expect(panel.getByText('None', { exact: true }), `at ${width}`).toHaveCount(0)
      const size = await box('pedal').evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height])
      expect(size, `at ${width}`).toEqual([GRID[width]![1], 21])
    }
  } finally {
    await app.close()
  }
})

test('a value the model says is assumed reads so in the warn colour, and its field has a dashed edge', async () => {
  test.setTimeout(120_000)
  const { app, panel } = await opened()
  try {
    const drawn = (name: string) =>
      panel.locator(`[data-param="${name}"]`).evaluate((row) => {
        const probe = row.appendChild(document.createElement('i'))
        probe.style.color = 'var(--warn)'
        const warn = getComputedStyle(probe).color
        probe.remove()
        const word = row.querySelector('.torno-param-source') as HTMLElement
        return { word: word.textContent, warns: getComputedStyle(word).color === warn, edge: getComputedStyle(row.querySelector('.torno-param-field')!).borderTopStyle }
      })
    expect(await drawn('along_arm')).toEqual({ word: 'assumed', warns: true, edge: 'dashed' })
    expect(await drawn('floor_wall')).toEqual({ word: 'brief', warns: false, edge: 'solid' })
  } finally {
    await app.close()
  }
})

test('a try opens its row in place: the comment whole, the slider with the file’s value marked, and Reset', async () => {
  test.setTimeout(120_000)
  const { app, page, panel } = await opened()
  try {
    const row = panel.locator('[data-param="corner_r"]')
    const open = row.locator('.torno-param-open')
    await expect(open).toHaveCount(0)
    const field = row.getByRole('spinbutton', { name: 'Try corner_r' })
    await field.fill('6')
    await field.press('Enter')
    await expect(row).toHaveAttribute('data-tried', '')
    await expect(open.getByText('Kept by torno, not in the model file yet. The file has 3.5 mm.')).toBeVisible()
    // It stays open when the keys have left it.
    await field.evaluate((el) => (el as HTMLElement).blur())
    await expect(open.getByRole('button', { name: 'Reset corner_r' })).toBeVisible()
    await expect(open.getByRole('slider', { name: 'Try corner_r (slider)' })).toHaveValue('6')

    const drawn = () =>
      row.evaluate((el) => {
        const colour = (token: string): string => {
          const probe = el.appendChild(document.createElement('i'))
          probe.style.color = `var(${token})`
          const found = getComputedStyle(probe).color
          probe.remove()
          return found
        }
        const of = (selector: string) => el.querySelector(selector) as HTMLElement
        const said = of('.torno-param-said')
        const slider = of('.torno-param-slider').getBoundingClientRect()
        const was = of('.torno-param-was').getBoundingClientRect()
        const edge = getComputedStyle(of('.torno-param-field'))
        return {
          wholeComment: said.scrollWidth <= said.clientWidth && said.textContent!.endsWith('has room for'),
          // Where the file's 3.5 stands on the way from 0 to 8, between the thumb's two ends.
          mark: Math.abs(was.left + was.width / 2 - (slider.left + 8 + (slider.width - 16) * (3.5 / 8))) < 1.5,
          field: [edge.borderTopColor === colour('--ink'), edge.backgroundColor === colour('--accent-soft')],
          name: getComputedStyle(of('.torno-param-name')).backgroundColor === colour('--accent-soft')
        }
      })
    for (const width of WIDTHS) {
      await widen(page, width)
      await expect.poll(drawn, { message: `at ${width}` }).toEqual({ wholeComment: true, mark: true, field: [true, true], name: true })
      const { sideways, past } = await measured(panel)
      expect([sideways, past], `at ${width}`).toEqual([[0, 0, 0], []])
    }

    await open.getByRole('button', { name: 'Reset corner_r' }).click()
    await expect(row).not.toHaveAttribute('data-tried', '')
    await expect(field).toHaveValue('3.5')
  } finally {
    await app.close()
  }
})

test('a press below an open row lands where it was aimed: the row closes after it', async () => {
  test.setTimeout(120_000)
  const { app, panel } = await opened()
  try {
    const above = panel.locator('[data-param="corner_r"]')
    await above.getByRole('spinbutton', { name: 'Try corner_r' }).click()
    await expect(above.locator('.torno-param-open')).toHaveCount(1)
    await panel.getByRole('button', { name: 'Try has_lid' }).click()
    await expect(panel.getByRole('button', { name: 'Try has_lid' })).toHaveAttribute('aria-pressed', 'false')
    await expect(above.locator('.torno-param-open')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('many fields are found with /, from the panel alone, and filtered by the four counts', async () => {
  test.setTimeout(120_000)
  const { app, page, panel } = await opened()
  try {
    const box = panel.getByRole('textbox', { name: 'Find a value' })
    const shown = panel.locator('[data-param]:visible')
    // With the keys outside the panel, / is not the panel's.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).focus()
    await page.keyboard.press('/')
    await expect(box).not.toBeFocused()
    // A press on a row's name gives the panel the keys, and / goes to the box.
    await panel.locator('[data-param="floor_wall"] .torno-param-name').click()
    await page.keyboard.press('/')
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('')
    await page.keyboard.type('corner')
    await expect(shown).toHaveCount(2)
    await expect(panel.getByRole('status').filter({ hasText: 'match' })).toHaveText(`2 of ${FIELDS.length} match`)
    // Why each matched is there to read.
    await expect(panel.locator('[data-param="corner_r"] .torno-param-doc')).toBeVisible()
    for (const width of WIDTHS) {
      await widen(page, width)
      const { sideways, past } = await measured(panel)
      expect([sideways, past], `finding at ${width}`).toEqual([[0, 0, 0], []])
    }
    await page.keyboard.press('Escape')
    await expect(box).toHaveValue('')
    await expect(shown).toHaveCount(FIELDS.length)
    // The panel kept the keys.
    await page.keyboard.press('/')
    await expect(box).toBeFocused()

    const counts = panel.getByRole('group', { name: 'Show' }).getByRole('button')
    await expect(counts).toHaveText([`${FIELDS.length}all`, '2assumed', '1brief', '1no source'])
    await counts.nth(1).click()
    await expect(shown).toHaveCount(2)
    await expect(counts.nth(1)).toHaveAttribute('aria-pressed', 'true')
    for (const width of WIDTHS) {
      await widen(page, width)
      const { sideways, past } = await measured(panel)
      expect([sideways, past], `filtered at ${width}`).toEqual([[0, 0, 0], []])
    }
    await counts.nth(0).click()

    // A try puts the band over the list, which takes all of them back.
    await expect(panel.getByRole('group', { name: 'Values you are trying' })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Try has_lid' }).click()
    const band = panel.getByRole('group', { name: 'Values you are trying' })
    await expect(band).toContainText('1 value tried, kept by torno')
    // A flag turned off is tried like any field: its button lets the box's fill show.
    await expect(panel.getByRole('button', { name: 'Try has_lid' })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    for (const width of WIDTHS) {
      await widen(page, width)
      const { sideways, past } = await measured(panel)
      expect([sideways, past], `with the band at ${width}`).toEqual([[0, 0, 0], []])
    }
    await band.getByRole('button', { name: 'Reset all values' }).click()
    await expect(band).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a name too long for its column is cut with an ellipsis, and its title holds it whole', async () => {
  test.setTimeout(120_000)
  const { app, panel } = await opened()
  try {
    const drawn = (name: string) =>
      panel.locator(`[data-param="${name}"] .torno-param-name`).evaluate((named) => ({
        cut: named.scrollWidth > named.clientWidth,
        ellipsis: getComputedStyle(named).textOverflow,
        wraps: getComputedStyle(named).whiteSpace,
        title: named.getAttribute('title') ?? ''
      }))
    await expect.poll(() => drawn(LONG)).toEqual({ cut: true, ellipsis: 'ellipsis', wraps: 'nowrap', title: `${LONG}\nassumed: not given` })
  } finally {
    await app.close()
  }
})
