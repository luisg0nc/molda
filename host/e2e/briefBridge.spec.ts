// The brief as the real app wires it: the agent's tools, the window's bridge, the checks that run by themselves, and a
// question of the agent's answered from a list. With the example toolkit (`pnpm build` first) and the stand-in agent:
// never the real claude. It draws nothing of the brief: the window's own parts have specs of their own.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { newSession, say, screen, status, turn } from './helpers'
import { launch, tempProject } from './launch'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

/** A project with two notes, `a` and `b`, both at the origin. */
function projectOfTwoNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ['a', 'b'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
const entries = async (page: Page) => page.evaluate((id) => window.molda.brief.list(id), await projectId(page))
const cables = async (page: Page) => page.evaluate(async (id) => (await window.molda.links.list(id)).map((link) => `${link.id} ${link.cable}`), await projectId(page))
/** What the chat of the session holds. */
const chat = (page: Page) => page.evaluate(async () => (await window.molda.chat.history(window.__moldaTest!.state().session!.sessionId)).items)
const askCard = (page: Page) => screen(page).getByRole('region', { name: 'Request from Claude Code' })
/** The links `molda.json` holds. */
const linksKept = (dir: string): unknown => (JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { links?: unknown }).links
/** The lines the last prompt was told. */
async function told(page: Page): Promise<string> {
  const added = screen(page).locator('.chat-added').last()
  await added.getByRole('button', { name: 'Show text' }).click()
  return added.locator('.chat-added-text').innerText()
}

const ASK = {
  questions: [
    { question: 'a: Which way up?', header: 'Up', options: [{ label: 'Up' }, { label: 'Down' }] },
    { question: 'Which colour?', header: 'Colour', options: [{ label: 'Red' }, { label: 'Blue' }] }
  ]
}

test("the agent writes a link and its check, the checks run by themselves, and a question of its is answered from a list", async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newSession(page)
    await expect.poll(async () => page.evaluate(async (id) => (await window.molda.builds.state(id)).map((one) => `${one.item} ${one.status}`).sort(), await projectId(page))).toEqual(['a ok', 'b ok'])

    await turn(page, 'tool mcp__molda__link_add {"a":"a","b":"b","says":"sits in"}')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"requirement","scope":"a-b","text":"The faces meet","check":{"test":"lines-up","a":"a/face","b":"b/face"}}')
    await expect.poll(async () => (await entries(page))[0]?.verdict?.words).toBe('Passing, 0.00 mm')
    expect((await entries(page))[0]).toMatchObject({ id: 'E1', by: 'agent', turn: { prompt: expect.any(String) } })
    await expect.poll(() => cables(page)).toEqual(['a-b passing'])

    // A place changes: the check runs again with no one asking.
    await turn(page, 'tool mcp__molda__item_place {"item":"b","position":[2,0,0]}')
    await expect.poll(() => cables(page)).toEqual(['a-b failing'])
    // And the next prompt says so, with no Stop holding the turn that ended.
    await turn(page, 'say again')
    expect(await told(page)).toContain('Failing: E1 on a-b')

    await turn(page, 'tool mcp__molda__project {}')
    expect(JSON.stringify(await chat(page))).toContain('example_says-words, for a note of example')

    // Claude asks two questions: each is an entry, one on the item its text begins with.
    await say(page, `ask AskUserQuestion ${JSON.stringify(ASK)}`)
    await expect.poll(async () => (await entries(page)).filter((one) => one.question?.state === 'open').map((one) => `${one.id} ${one.scope.on}`)).toEqual(['E2 item', 'E3 project'])
    const sessionId = await page.evaluate(() => window.__moldaTest!.state().session!.sessionId)
    const requestId = await expect
      .poll(async () => (await chat(page)).some((item) => item.kind === 'ask' && item.state === 'open'))
      .toBe(true)
      .then(async () => {
        const ask = (await chat(page)).find((item) => item.kind === 'ask' && item.state === 'open')
        return ask?.kind === 'ask' ? ask.requestId : ''
      })

    // One answered in the list while the other is open: held, and the card is told it.
    expect(await page.evaluate((at) => window.molda.brief.answer(at, 'E2', 'Down'), dir)).toMatchObject({ ok: true })
    expect(await page.evaluate(([s, r]) => window.molda.brief.chosen(s, r), [sessionId, requestId] as const)).toEqual({ 'a: Which way up?': 'Down' })
    expect(await page.evaluate((at) => window.molda.brief.answer(at, 'E2', 'Up'), dir)).toEqual({ ok: false, refusal: 'Already answered in the list: "Down".' })
    // The other answers the ask: the agent gets both.
    await page.evaluate((at) => window.molda.brief.answer(at, 'E3', 'Blue'), dir)
    await expect.poll(async () => (await chat(page)).find((item) => item.kind === 'ask')).toMatchObject({ state: 'allowed', answer: expect.stringContaining('Down') })
    const sent = (await chat(page)).find((item) => item.kind === 'tool' && item.name === 'AskUserQuestion')
    expect(sent?.kind === 'tool' && sent.result).toContain('"answers":{"a: Which way up?":"Down","Which colour?":"Blue"}')

    // A file of the person's, by its path. A file made in the page is nowhere on the disk.
    expect(await page.evaluate(() => window.molda.files.pathOf(new File(['x'], 'x.png')))).toBe('')
    const photo = join(tempProject(), 'photo.png')
    writeFileSync(photo, 'png')
    const added = await page.evaluate(([id, path]) => window.molda.brief.addReferences(id, { on: 'item', item: 'a' }, [path]), [await projectId(page), photo] as const)
    expect(added[0]).toMatchObject({ kind: 'reference', by: 'person', text: 'photo.png' })

    // A question left open, answered while its project is closed: the next prompt says it.
    await turn(page, 'tool mcp__molda__entry_add {"kind":"question","text":"b: Thicker?","options":["Yes","No"]}')
    await page.evaluate(() => window.molda.projects.close())
    await expect.poll(() => projectId(page)).toBe('')
    const asked = JSON.parse(readFileSync(join(dir, '.molda', 'brief.json'), 'utf8')).entries.at(-1)
    expect(await page.evaluate(([at, id]) => window.molda.brief.answer(at, id, 'No'), [dir, asked.id] as const)).toMatchObject({ ok: true })
    await page.evaluate((folder) => window.__moldaTest!.open(folder), dir)
    await expect.poll(async () => (await entries(page)).find((one) => one.id === asked.id)?.question?.answer).toBe('No')
    // The reopened project has the verdict of its check.
    await expect.poll(async () => (await entries(page))[0]?.verdict?.state).toBe('failing')
    await newSession(page)
    await turn(page, 'say hello')
    expect(await told(page)).toContain(`Answered since your last prompt: ${asked.id} "b: Thicker?": "No" (in the list)`)
  } finally {
    await app.close()
  }
})

test("a link of the agent's becomes the person's when they say it anew on the Map, and the agent then changes it no more", async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newSession(page)
    await turn(page, 'tool mcp__molda__link_add {"a":"a","b":"b","says":"sits in"}')
    expect(linksKept(dir)).toEqual([{ id: 'a-b', a: 'a', b: 'b', says: 'sits in', by: 'agent' }])

    const map = page.getByRole('region', { name: 'Items' })
    await map.getByRole('button', { name: /^a sits in b/ }).focus()
    await page.keyboard.press('F2')
    const field = map.getByRole('textbox', { name: 'What a does to b' })
    await field.fill('rests on')
    await field.press('Enter')
    await expect(map.getByRole('button', { name: /^a rests on b/ })).toBeVisible()
    const theirs = [{ id: 'a-b', a: 'a', b: 'b', says: 'rests on', by: 'person' }]
    await expect.poll(() => linksKept(dir)).toEqual(theirs)

    for (const asked of ['link_edit {"id":"a-b","says":"holds"}', 'link_remove {"id":"a-b"}', 'item_remove {"item":"a"}']) {
      // The removal of an item is asked of the person first, and is refused whatever they answer.
      if (asked.startsWith('item_remove')) {
        await say(page, `tool mcp__molda__${asked}`)
        await askCard(page).getByRole('button', { name: 'Allow', exact: true }).click()
        await expect(status(page)).toHaveText('Idle')
      } else await turn(page, `tool mcp__molda__${asked}`)
    }
    const said = JSON.stringify(await chat(page))
    expect(said).toContain("The link a-b is the person's: you cannot change its words, so ask them to.")
    expect(said).toContain("The link a-b is the person's: you cannot remove it, so ask them to.")
    expect(said).toContain("The item a is in the link a-b, which is the person's: you cannot remove it, so ask them to.")
    expect(linksKept(dir)).toEqual(theirs)
  } finally {
    await app.close()
  }
})
