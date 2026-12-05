// A toolkit's `chat.insert` in the real window: the example's button puts its line in the chat's box at the caret, in
// place of a selection, and moves the focus there; nothing is sent. And when it is refused: it is taken from the handler
// of a press itself, and from nothing that runs once the press has been dealt. With the stand-in agent: never the real
// claude.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { composer, needsWebGL, newItem, newSession, screen } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

/**
 * The example's UI, with a panel whose buttons call `chat.insert` at one moment or another, a switch with a key whose
 * `changed` calls it, a layer that calls it as it hears a press, and a timer a spec sets going from outside any press.
 */
const UI = `
import { activate as example } from './ui.js'

export function activate(host) {
  example(host)
  const probes = globalThis.__moldaTest?.probes
  if (!probes) return
  probes.said = []
  const attempt = (name) => {
    const active = navigator.userActivation.isActive
    try {
      host.chat.insert('[' + name + ']')
      probes.said.push([name, 'put', active])
    } catch (e) {
      probes.said.push([name, e.message.startsWith('chat.insert can be called only') ? 'refused' : e.message, active])
    }
  }
  host.panels.register('note', 'probe', {
    mount(el, ctx) {
      const button = (name, press) => {
        const made = el.ownerDocument.createElement('button')
        made.type = 'button'
        made.textContent = name
        made.onclick = press
        return made
      }
      const picker = () => {
        const made = el.ownerDocument.createElement('select')
        made.setAttribute('aria-label', 'Pick')
        for (const name of ['one', 'two']) made.append(new Option(name))
        made.onchange = () => attempt('change')
        return made
      }
      // A field a toolkit keeps the keys of to itself, as one does so that nothing else hears what is typed in it.
      const field = () => {
        const made = el.ownerDocument.createElement('input')
        made.setAttribute('aria-label', 'Typed')
        made.onkeydown = (e) => e.stopPropagation()
        made.oninput = () => attempt('input')
        return made
      }
      el.replaceChildren(
        button('Now', () => attempt('now')),
        button('After a timer', () => setTimeout(() => attempt('timer'), 0)),
        button('After a call', async () => {
          await host.call('read', { item: ctx.item.id })
          attempt('call')
        }),
        button('Stopped', (e) => {
          e.stopPropagation()
          attempt('stopped')
          setTimeout(() => attempt('stopped timer'), 0)
        }),
        picker(),
        field()
      )
      return () => el.replaceChildren()
    }
  })
  host.scene.tools.register('note', {
    id: 'quote',
    name: 'Quote',
    icon: 'dist/icons/frame.svg',
    key: 'u',
    type: 'switch',
    changed: () => attempt('tool')
  })
  host.scene.layers.register('note', {
    attach(layer) {
      layer.onPointer((e) => {
        if (e.type !== 'move') attempt('layer ' + e.type)
      })
    }
  })
  probes.keepTrying = () => {
    const timer = setInterval(() => attempt('interval'), 20)
    probes.enough = () => clearInterval(timer)
  }
}
`

function probeToolkit(): { project: string; toolkits: string } {
  const toolkits = exampleToolkitAlone()
  const manifest = join(toolkits, 'example', 'toolkit.json')
  const was = JSON.parse(readFileSync(manifest, 'utf8')) as { panels: object[] }
  writeFileSync(manifest, JSON.stringify({ ...was, ui: 'dist/probe.js', panels: [{ id: 'probe', kind: 'note', name: 'Probe' }, ...was.panels] }))
  writeFileSync(join(toolkits, 'example', 'dist', 'probe.js'), UI)
  const project = tempProject()
  mkdirSync(join(project, 'todo'))
  writeFileSync(join(project, 'todo', 'note.md'), '# todo\n')
  const items = [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return { project, toolkits }
}

type Said = [name: string, outcome: string, activation: boolean]
interface Probes {
  said: Said[]
  keepTrying(): void
  enough(): void
}

/** What was tried since this was last asked, each as `<name> <outcome>`. */
const said = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window.__moldaTest!.probes as unknown as Probes).said.splice(0).map(([name, outcome]) => `${name} ${outcome}`))
const heard = async (page: Page, expected: string[]): Promise<void> => {
  const all: string[] = []
  await expect.poll(async () => (all.push(...(await said(page))), all)).toEqual(expected)
}

async function onTheNote(page: Page): Promise<void> {
  await newSession(page)
  await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
}

const itemPage = (page: Page, id: string) => page.getByRole('region', { name: `Item ${id}` })
/** What the chat of the session holds. */
const chat = (page: Page) => page.evaluate(async () => (await window.molda.chat.history(window.__moldaTest!.state().session!.sessionId)).items)

test("the example's button puts its line in the box at the caret, replaces a selection, takes the focus and sends nothing", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newItem(page, 'todo')
    await expect(page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true })).toBeVisible()
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n')
    await newSession(page)
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    const ask = itemPage(page, 'todo').getByRole('button', { name: 'Ask about the note', exact: true })
    const box = composer(page)
    const line = 'What is in the note todo? '

    // An empty box: the line is there, the caret after it, and the keys are in the box.
    await ask.click()
    await expect(box).toHaveValue(line)
    await expect(box).toBeFocused()
    expect(await box.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([line.length, line.length])

    // At the caret, in the middle of what is written.
    await box.fill('before after')
    await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 7))
    await ask.click()
    await expect(box).toHaveValue(`before ${line}after`)
    expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(7 + line.length)

    // In place of what is selected.
    await box.fill('one two three')
    await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 7))
    await ask.click()
    await expect(box).toHaveValue(`one ${line} three`)

    // Nothing was sent: the chat holds no prompt, and the agent is idle.
    expect((await chat(page)).filter((item) => item.kind === 'user')).toEqual([])
    await expect(screen(page).locator('.chat-user')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("chat.insert is taken in the handler of the person's act, and refused as a field is typed in, after a timer, an awaited call or a key typed elsewhere", async () => {
  const { project, toolkits } = probeToolkit()
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await onTheNote(page)
    const button = (name: string) => itemPage(page, 'todo').getByRole('button', { name, exact: true })
    const box = composer(page)

    await button('Now').click()
    await heard(page, ['now put'])
    await expect(box).toHaveValue('[now]')
    // By the keys: Enter and Space on the button are presses too.
    await button('Now').press('Enter')
    await heard(page, ['now put'])
    await button('Now').press(' ')
    await heard(page, ['now put'])

    await box.fill('')
    await button('After a timer').click()
    await heard(page, ['timer refused'])
    await button('After a call').click()
    await heard(page, ['call refused'])
    // A handler that stops the event: it is in the press all the same, and its timer is not.
    await button('Stopped').click()
    await heard(page, ['stopped put', 'stopped timer refused'])
    await expect(box).toHaveValue('[stopped]')

    // A choice made in a field, by the keys, is an act of the person's.
    await box.fill('')
    const pick = itemPage(page, 'todo').getByRole('combobox', { name: 'Pick', exact: true })
    await pick.focus()
    // On a Mac the arrows open a closed select's list, which is the system's own; an option's first letter chooses it.
    await page.keyboard.press(process.platform === 'darwin' ? 't' : 'ArrowDown')
    await expect(pick).toHaveValue('two')
    await heard(page, ['change put'])
    await expect(box).toHaveValue('[change]')

    // Letters typed in a field are not: the keys stay in the field at each, though its keydown was stopped.
    await box.fill('')
    const typed = itemPage(page, 'todo').getByRole('textbox', { name: 'Typed', exact: true })
    await typed.pressSequentially('abc')
    await heard(page, ['input refused', 'input refused', 'input refused'])
    await expect(typed).toHaveValue('abc')
    await expect(typed).toBeFocused()
    await expect(box).toHaveValue('')

    // A timer of a toolkit's while the person types: the browser still counts the activation of their keys.
    await box.fill('')
    await box.focus()
    await page.evaluate(() => (window.__moldaTest!.probes as unknown as Probes).keepTrying())
    await page.keyboard.type('typed by the person', { delay: 15 })
    const tried = () => page.evaluate(() => (window.__moldaTest!.probes as unknown as Probes).said)
    await expect.poll(async () => (await tried()).filter(([, , active]) => active).length).toBeGreaterThan(3)
    await page.evaluate(() => (window.__moldaTest!.probes as unknown as Probes).enough())
    expect([...new Set((await tried()).map(([name, outcome]) => `${name} ${outcome}`))]).toEqual(['interval refused'])
    await expect(box).toHaveValue('typed by the person')
  } finally {
    await app.close()
  }
})

test("chat.insert is taken from a scene tool's changed, by its button and its key, and from a layer that hears a press", async () => {
  const { project, toolkits } = probeToolkit()
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await onTheNote(page)
    await expect.poll(() => page.evaluate(() => window.__moldaTest?.scene()?.drawn ?? [])).toEqual(['todo'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)

    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    const at = (await page.evaluate(() => window.__moldaTest!.point('todo/title')))!
    await said(page)
    // A layer hears its press from the scene's own listeners, the release from one on the window.
    await page.mouse.click(view.x + at.x, view.y + at.y)
    await heard(page, ['layer down put', 'layer up put'])

    const quote = page.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Quote', exact: true })
    await quote.click()
    await heard(page, ['tool put'])
    await expect(quote).toHaveAttribute('aria-pressed', 'true')

    // The insert took the keys to the chat's box; the view has to have them for a tool's key. The window's listener
    // of the tools' keys came after the one that tells a press, and hears it inside the press all the same.
    await quote.focus()
    await page.keyboard.press('u')
    await heard(page, ['tool put'])
    await expect(quote).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})
