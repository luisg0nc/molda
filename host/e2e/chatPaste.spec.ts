// Pictures pasted or dropped into the chat (`pnpm build` first). A paste or a drop is a synthetic event the window is
// handed here, with files made in the page: no clipboard is read or written and no window is shown. The stand-in agent
// says the SHA-256 of each picture block it was handed (`hashes`), which is held against the project's kept files.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { composer, newSession, screen, sizeOf, status } from './helpers'
import { launch, tempProject } from './launch'

const folder = (project: string): string => join(project, '.molda', 'chat', 'pictures')
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

type Made = { name: string; type: string; width: number; height: number } | { name: string; raw: 'oversize' | 'text' }

/**
 * Makes the files in the page (a canvas drawn and encoded, or bytes) and hands them to the box as a `paste` or a `drop`.
 * Answers what each file's bytes were, in base64, so that the run can hash them.
 */
async function give(page: Page, how: 'paste' | 'drop', files: Made[]): Promise<string[]> {
  return page.evaluate(
    async ({ how, files }) => {
      const made: File[] = []
      for (const spec of files) {
        if ('raw' in spec) {
          if (spec.raw === 'text') made.push(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], spec.name, { type: 'image/svg+xml' }))
          else {
            // Nine MiB that begin as a PNG: it is refused before anything is decoded.
            const bytes = new Uint8Array(9 * 1024 * 1024)
            bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
            made.push(new File([bytes], spec.name, { type: 'image/png' }))
          }
          continue
        }
        const canvas = document.createElement('canvas')
        canvas.width = spec.width
        canvas.height = spec.height
        const context = canvas.getContext('2d')!
        context.fillStyle = `hsl(${(made.length * 47) % 360} 70% 50%)`
        context.fillRect(0, 0, spec.width, spec.height)
        context.fillStyle = '#fff'
        context.fillRect(spec.width / 4, spec.height / 4, spec.width / 2, spec.height / 2)
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), spec.type, 0.9))
        made.push(new File([blob], spec.name, { type: spec.type }))
      }
      const transfer = new DataTransfer()
      for (const file of made) transfer.items.add(file)
      const box = document.querySelector('[data-chat-composer]')!
      const target = how === 'paste' ? box : box.closest('.chat-box')!
      const event = how === 'paste' ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      const encoded: string[] = []
      for (const file of made) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        let text = ''
        for (let at = 0; at < Math.min(bytes.length, 1 << 22); at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
        encoded.push(btoa(text))
      }
      return encoded
    },
    { how, files }
  )
}

const attached = (page: Page) => screen(page).getByRole('list', { name: 'Pictures to send' })
const problem = (page: Page) => screen(page).locator('.chat-problem')

test('pasted pictures, a png, a jpeg and a webp, are sent as the bytes that are kept, and shown in the prompt', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await newSession(page)
    const sent = (await give(page, 'paste', [
      { name: 'a.png', type: 'image/png', width: 40, height: 30 },
      { name: 'b.jpg', type: 'image/jpeg', width: 64, height: 48 },
      { name: 'c.webp', type: 'image/webp', width: 32, height: 32 }
    ])).map((data) => Buffer.from(data, 'base64'))
    await expect(attached(page).getByRole('listitem')).toHaveCount(3)
    await expect(attached(page).getByText('sent smaller')).toHaveCount(0)

    await composer(page).fill('hashes')
    await composer(page).press('Enter')
    await expect(attached(page)).toHaveCount(0)
    await expect(screen(page).locator('.chat-turn')).toHaveCount(1)
    await expect(status(page)).toHaveText('Idle')
    // What the agent was handed is what is kept, under its hash.
    await expect(screen(page).locator('.chat-text')).toHaveText(`hashes: 3 ${sent.map(sha).join(' ')}`)
    expect(readdirSync(folder(project)).sort()).toEqual([`${sha(sent[0])}.png`, `${sha(sent[1])}.jpg`, `${sha(sent[2])}.webp`].sort())
    expect(readFileSync(join(folder(project), `${sha(sent[1])}.jpg`))).toEqual(sent[1])

    // They are in the prompt, drawn from the kept files.
    const user = screen(page).locator('.chat-user')
    await expect(user.getByRole('img')).toHaveCount(3)
    await expect(user.getByRole('img', { name: 'Picture you sent, 40 by 30' })).toHaveAttribute('src', new RegExp(`^molda-project://[a-z0-9]+/chat/pictures/${sha(sent[0])}\\.png$`))
    await expect.poll(() => user.getByRole('img').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(40)
  } finally {
    await app.close()
  }
})

test('a picture over the long edge is sent smaller, and says so', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await newSession(page)
    await give(page, 'drop', [{ name: 'wide.png', type: 'image/png', width: 3000, height: 1000 }])
    await expect(attached(page).getByRole('listitem')).toHaveCount(1)
    await expect(attached(page).getByText('sent smaller')).toBeVisible()
    await composer(page).fill('hashes')
    await composer(page).press('Enter')
    await expect(screen(page).locator('.chat-turn')).toHaveCount(1)
    const [file] = readdirSync(folder(project))
    expect(sizeOf(readFileSync(join(folder(project), file)))).toEqual({ width: 2000, height: 667 })
    await expect(screen(page).locator('.chat-text')).toHaveText(`hashes: 1 ${file.replace(/\.png$/, '')}`)
  } finally {
    await app.close()
  }
})

test('Enter while a pasted picture is still being taken in sends nothing, and the next Enter sends it with the text', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await newSession(page)
    // The window's decoder waits until the run lets it go, as it takes seconds over a large picture.
    await page.evaluate(() => {
      const real = window.createImageBitmap.bind(window)
      const held = window as unknown as { letGo: () => void }
      const open = new Promise<void>((done) => (held.letGo = done))
      window.createImageBitmap = (async (...args: Parameters<typeof real>) => (await open, real(...args))) as typeof window.createImageBitmap
    })
    await composer(page).fill('hashes')
    const [sent] = (await give(page, 'paste', [{ name: 'a.png', type: 'image/png', width: 40, height: 30 }])).map((data) => Buffer.from(data, 'base64'))
    const taking = screen(page).getByRole('status').filter({ hasText: 'Adding a picture' })
    await expect(taking).toBeVisible()
    await expect(screen(page).getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
    await composer(page).press('Enter')
    await expect(composer(page)).toHaveValue('hashes')
    await expect(screen(page).locator('.chat-user')).toHaveCount(0)

    await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo())
    await expect(attached(page).getByRole('listitem')).toHaveCount(1)
    await expect(taking).toHaveCount(0)
    await composer(page).press('Enter')
    await expect(screen(page).locator('.chat-text')).toHaveText(`hashes: 1 ${sha(sent)}`)
    await expect(attached(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a picture over 8 MiB, a ninth and what is no picture are refused in words, with nothing sent and the text kept', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await newSession(page)
    await composer(page).fill('what I was writing')

    await give(page, 'paste', [{ name: 'huge.png', raw: 'oversize' }])
    await expect(problem(page)).toHaveText('huge.png is over 8 MiB, so it is not sent.')
    await expect(attached(page)).toHaveCount(0)

    await give(page, 'drop', [{ name: 'logo.svg', raw: 'text' }])
    await expect(problem(page)).toHaveText('logo.svg is not a PNG, JPEG or WebP picture, so it is not sent.')
    await expect(composer(page)).toHaveValue('what I was writing')

    await give(
      page,
      'drop',
      Array.from({ length: 8 }, (_, i) => ({ name: `${i}.png`, type: 'image/png', width: 8 + i, height: 8 }))
    )
    await expect(attached(page).getByRole('listitem')).toHaveCount(8)
    await give(page, 'paste', [{ name: 'ninth.png', type: 'image/png', width: 20, height: 20 }])
    await expect(problem(page)).toHaveText('At most 8 pictures go with a message.')
    await expect(attached(page).getByRole('listitem')).toHaveCount(8)
    await expect(composer(page)).toHaveValue('what I was writing')

    // One picture comes out, and none of this sent anything.
    await attached(page).getByRole('button', { name: 'Remove 0.png' }).click()
    await expect(attached(page).getByRole('listitem')).toHaveCount(7)
    await expect(screen(page).locator('.chat-user')).toHaveCount(0)
    expect(() => readdirSync(folder(project))).toThrow()
  } finally {
    await app.close()
  }
})

test('a turn the CLI refuses for its picture shows why and gives the text and the picture back', async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newSession(page)
    await give(page, 'paste', [{ name: 'a.png', type: 'image/png', width: 40, height: 30 }])
    await composer(page).fill('refuse-pictures')
    await composer(page).press('Enter')
    await expect(screen(page).locator('.chat-turn')).toContainText('Failed: Could not process image')
    await expect(problem(page)).toContainText('Could not process image')
    await expect(composer(page)).toHaveValue('refuse-pictures')
    await expect(attached(page).getByRole('listitem')).toHaveCount(1)
  } finally {
    await app.close()
  }
})

test('a resumed chat shows its pictures from the store, and says when one is no longer kept', async () => {
  const project = tempProject()
  const first = await launch({ agent: true, project })
  let kept: string[]
  try {
    await newSession(first.page)
    await give(first.page, 'paste', [
      { name: 'a.png', type: 'image/png', width: 40, height: 30 },
      { name: 'b.jpg', type: 'image/jpeg', width: 64, height: 48 }
    ])
    await composer(first.page).fill('hashes')
    await composer(first.page).press('Enter')
    await expect(screen(first.page).locator('.chat-turn')).toHaveCount(1)
    kept = readdirSync(folder(project))
    expect(kept).toHaveLength(2)
  } finally {
    await first.app.close()
  }
  // One of the two is gone, as the oldest go.
  rmSync(join(folder(project), kept.find((name) => name.endsWith('.jpg'))!))

  const again = await launch({ agent: true, config: first.config })
  try {
    const earlier = screen(again.page).locator('.chat-earlier')
    await expect(earlier).toContainText('hashes')
    await expect.poll(() => earlier.getByRole('img', { name: 'Picture you sent, 40 by 30' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(40)
    await expect(earlier).toContainText('This picture is no longer kept')
    expect(readFileSync(join(project, '.molda', 'chat', readdirSync(join(project, '.molda', 'chat')).find((n) => n.endsWith('.jsonl'))!), 'utf8')).not.toContain('"data"')
  } finally {
    await again.app.close()
  }
})
