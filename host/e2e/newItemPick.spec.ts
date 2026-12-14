// "New item" on the Map for a kind that starts from a file (`KindDef.createPick`), with the example toolkit's clip: the
// system's dialog is answered by the run's switch (none is ever shown), then the app's own question, and the file's
// folder never reaches the window.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, newItemForm } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const items = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
/** The form of the ghost card, opened, and what is in it. */
async function form(page: Page): Promise<{ it: Locator; kinds: Locator; kind: (name: string) => Locator; id: Locator; press: Locator }> {
  const it = await newItemForm(page)
  const kinds = it.getByRole('radiogroup', { name: 'Kind of the new item' })
  return {
    it,
    kinds,
    kind: (name) => kinds.getByRole('radio', { name, exact: true }),
    id: it.getByRole('textbox', { name: 'Id of the new item' }),
    press: it.getByRole('button', { name: 'Make item', exact: true })
  }
}

/** A toolkit whose one kind needs a field beside its file: the form lists it to be asked of Claude. */
function needsMore(): string {
  const folder = exampleToolkitAlone()
  const kit = join(folder, 'more')
  mkdirSync(kit)
  writeFileSync(join(kit, 'toolkit.json'), JSON.stringify({ id: 'more', name: 'More', version: '1.0.0', sdk: '^1.0.0', description: 'Needs more', items: [{ kind: 'rig', name: 'Rig' }], dependsOn: [], main: 'main.mjs' }))
  const zod = pathToFileURL(require.resolve('zod')).href
  writeFileSync(
    join(kit, 'main.mjs'),
    `import { z } from ${JSON.stringify(zod)}
export function activate(host) {
  host.items.registerKind({ kind: 'rig', name: 'Rig', createInput: { size: z.number() }, create: () => ({ 'rig.txt': 'x' }) })
}
`
  )
  return folder
}

test('a clip is made from the Map: the file, then the question with its name alone, then the item', async () => {
  const away = tempFolder('private-place')
  const source = join(away, 'words.txt')
  writeFileSync(source, 'some words\n')
  const dir = tempProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_FILE: source } })
  try {
    const { it, kinds, kind, id, press } = await form(page)
    await expect(kinds.getByRole('radio')).toHaveCount(4)
    await expect(kinds.locator('.item-new-kind b')).toHaveText(['Note', 'Clip', 'Fixture', 'Tally'])
    // The keys are on the kind first chosen, and the arrows choose another.
    await expect(kind('Note (Example)')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(kind('Clip (Example), from a file')).toBeChecked()
    await expect(it).toContainText('A file is asked for next.')
    await id.fill('words')
    await press.click()
    const question = page.getByRole('alertdialog', { name: 'Make a new Clip?' })
    await expect(question.locator('.confirm-line')).toHaveText(['Kind: Clip, of Example', 'Id: words', /^source: words\.txt \(\d+ bytes?\), the file you chose$/])
    expect(await question.innerText()).not.toContain('private-place')
    // Nothing is made while the question waits.
    expect(existsSync(join(dir, 'words'))).toBe(false)

    // A no makes nothing, and leaves the id in the form.
    await question.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(question).toHaveCount(0)
    expect(existsSync(join(dir, 'words'))).toBe(false)
    await expect(id).toHaveValue('words')

    await press.click()
    await question.getByRole('button', { name: 'Make it', exact: true }).click()
    await expect(items(page).locator('[data-item="words"]')).toContainText('Clip')
    expect(readFileSync(join(dir, 'words', 'clip.md'), 'utf8')).toBe('some words\n')
    // The form's create was told the person chose the file.
    expect(JSON.parse(readFileSync(join(dir, 'words', 'picked.json'), 'utf8'))).toEqual({ picked: true })
    await expect(it).toHaveCount(0)
    await expect((await form(page)).id).toHaveValue('')
    await expect(items(page).getByRole('alert')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('the agent’s item_new with the same path is not told the person chose it', async () => {
  const away = tempFolder('private-place')
  const source = join(away, 'words.txt')
  writeFileSync(source, 'some words\n')
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'example', kind: 'clip', id: 'words', input: { source } })).isError).toBeFalsy()
    expect(readFileSync(join(dir, 'words', 'clip.md'), 'utf8')).toBe('some words\n')
    expect(JSON.parse(readFileSync(join(dir, 'words', 'picked.json'), 'utf8'))).toEqual({ picked: false })
    // `picked` is no field of the input: the agent cannot claim it there either.
    const claimed = await call('item_new', { toolkit: 'example', kind: 'clip', id: 'more', input: { source, picked: true } })
    expect(claimed.isError).toBe(true)
  } finally {
    await app.close()
  }
})

test('with no file chosen nothing is asked and nothing is made', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const { kind, id, press } = await form(page)
    await kind('Clip (Example), from a file').check()
    await id.fill('words')
    await press.click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(press).toBeEnabled()
    expect(existsSync(join(dir, 'words'))).toBe(false)
    await expect(items(page).getByRole('alert')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a kind that needs more than a file is listed as one to ask Claude for, and cannot be chosen or pressed', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: needsMore() } })
  try {
    const { kind, id, press } = await form(page)
    await expect(kind('Rig (More), ask Claude for this one')).toBeDisabled()
    // The form still starts on a kind it can make.
    await expect(kind('Note (Example)')).toBeChecked()
    await id.fill('thing')
    await expect(press).toBeEnabled()
    expect(existsSync(join(dir, 'thing'))).toBe(false)
  } finally {
    await app.close()
  }
})
