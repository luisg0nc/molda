// A real quit, which `index.ts` alone decides: no unit test can import it.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launch, tempFolder } from './launch'

test("a normal quit calls each toolkit's deactivate, and waits for it to end", async () => {
  const toolkits = tempFolder('toolkits')
  const dir = join(toolkits, 'leaver')
  mkdirSync(dir)
  const manifest = { id: 'leaver', name: 'Leaver', version: '1.0.0', sdk: '^1.0.0', description: 'Says when it left', items: [], dependsOn: [], main: 'main.mjs' }
  writeFileSync(join(dir, 'toolkit.json'), JSON.stringify(manifest))
  const mark = join(tempFolder('mark'), 'left')
  // Takes a while, as ending a process does.
  writeFileSync(
    join(dir, 'main.mjs'),
    `import { writeFileSync } from 'node:fs'
export function activate() {}
export async function deactivate() {
  await new Promise((resolve) => setTimeout(resolve, 500))
  writeFileSync(${JSON.stringify(mark)}, 'left')
}
`
  )
  const { app } = await launch({ env: { MOLDA_TOOLKITS: toolkits } })
  expect(existsSync(mark)).toBe(false)
  await app.close()
  expect(existsSync(mark)).toBe(true)
})
