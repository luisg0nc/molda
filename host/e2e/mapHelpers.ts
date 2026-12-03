// What the specs of the Map share. Nothing here takes a screenshot: all is read from the page.
import type { Locator, Page } from '@playwright/test'

/** Takes hold of an item's handle and carries it to the middle of another's card; the release is the caller's. */
export async function holdLink(page: Page, map: Locator, from: string, to: string): Promise<void> {
  await map.locator(`li[data-item="${from}"] .map-pic`).hover()
  await map.getByRole('button', { name: `Link ${from} to another item`, exact: true }).hover()
  await page.mouse.down()
  const card = (await map.locator(`li[data-item="${to}"]`).boundingBox())!
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2, { steps: 8 })
}

/** A link dragged from one card's handle onto another card. */
export async function dragLink(page: Page, map: Locator, from: string, to: string): Promise<void> {
  await holdLink(page, map, from, to)
  await page.mouse.up()
}

/** What is wrong with where the cables and tags are, by their boxes on the screen; empty when nothing is. */
export const misplaced = (map: Locator): Promise<string[]> =>
  map.evaluate((board) => {
    const wrong: string[] = []
    const box = (el: Element) => el.getBoundingClientRect()
    const cards = Array.from(board.querySelectorAll('li.map-item'), box)
    const tags = Array.from(board.querySelectorAll('.map-link'), box)
    // The px of the screen to one of the board's own.
    const first = board.querySelector<HTMLElement>('li.map-item')
    const scale = first ? first.getBoundingClientRect().width / first.offsetWidth : 1
    const over = (a: DOMRect, b: DOMRect, by = 1) => a.left < b.right - by && b.left < a.right - by && a.top < b.bottom - by && b.top < a.bottom - by
    const all = [...cards, ...tags]
    for (const [n, one] of all.entries()) if (all.slice(n + 1).some((other) => over(one, other))) wrong.push(`box ${n} lies over another`)
    // Whether a plug stands off a side of a box: it meets that edge, within the side's length. `into` is how far it
    // reaches past the edge into the box.
    const onSide = (plug: DOMRect, r: DOMRect, into: number) => {
      const near = (a: number, b: number) => Math.abs(a - b) <= 2
      const across = plug.top >= r.top - 2 && plug.bottom <= r.bottom + 2
      const along = plug.left >= r.left - 2 && plug.right <= r.right + 2
      return (
        (across && (near(plug.left, r.right - into * scale) || near(plug.right, r.left + into * scale))) ||
        (along && (near(plug.top, r.bottom - into * scale) || near(plug.bottom, r.top + into * scale)))
      )
    }
    for (const [n, cable] of Array.from(board.querySelectorAll('.molda-cable')).entries()) {
      const [port, end] = Array.from(cable.querySelectorAll('.molda-cable-plug'), box)
      if (!cards.some((card) => onSide(port!, card, 3))) wrong.push(`cable ${n} leaves no card`)
      if (!tags.some((tag) => onSide(end!, tag, 0))) wrong.push(`cable ${n} reaches no tag`)
      if (cable.hasAttribute('data-straight')) wrong.push(`cable ${n} found no way`)
    }
    // No cable runs under a card or through a tag: each is sampled all along, its plugs' reach aside.
    const inside = (x: number, y: number, r: DOMRect, by: number) => x > r.left + by && x < r.right - by && y > r.top + by && y < r.bottom - by
    for (const [n, path] of Array.from(board.querySelectorAll<SVGPathElement>('.molda-cable-jacket')).entries()) {
      const to = path.getScreenCTM()!
      for (let at = 0; at <= path.getTotalLength(); at += 4) {
        const { x, y } = path.getPointAtLength(at).matrixTransform(to)
        if (cards.some((card) => inside(x, y, card, 4 * scale))) wrong.push(`cable ${n} runs through a card`)
        if (tags.some((tag) => inside(x, y, tag, 2 * scale))) wrong.push(`cable ${n} runs through a tag`)
      }
    }
    return [...new Set(wrong)]
  })

/**
 * Each word of the board that is drawn under 10 px at the zoom it is at, with its size, empty when none is. A word is a
 * text that is seen: a toolkit's initial, which is drawn by its element, among them.
 */
export const smallWords = (map: Locator): Promise<string[]> =>
  map.locator('.map-board').evaluate((board) => {
    const zoom = Number((board as HTMLElement).style.getPropertyValue('--zoom'))
    const small = new Set<string>()
    const look = (el: Element, words: string): void => {
      if (!el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) return
      // One clipped to nothing is there for who hears the page, and is not drawn.
      if (getComputedStyle(el).clipPath === 'inset(50%)') return
      const size = parseFloat(getComputedStyle(el).fontSize) * zoom
      if (size < 9.99) small.add(`${words.trim()} (${size.toFixed(2)} px)`)
    }
    const walk = document.createTreeWalker(board, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent!.trim()) look(node.parentElement!, node.textContent!)
    for (const logo of board.querySelectorAll('.toolkit-logo-neutral')) look(logo, `initial ${logo.getAttribute('data-initial')}`)
    return [...small]
  })
