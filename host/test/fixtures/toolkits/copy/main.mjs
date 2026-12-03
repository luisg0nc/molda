// A toolkit for the specs. An item builds by copying its `source.txt`, and the file's own words say how the build goes:
// `slow <ms>` makes it take that long, `broken` makes it fail, and `torn` has it made with an error and a warning.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export function activate(host) {
  // Asks for a build of `box` after a wait, from a tool and from the window's call: the app says who asked.
  const again = async (project, note) => {
    await sleep(20)
    host.builds.request(project, 'box', { note })
  }
  host.tools.register({
    name: 'again',
    description: 'Builds box again',
    input: {},
    run: async (_input, { project }) => (await again(project, 'the tool asked'), { text: 'Asked.' })
  })
  host.ui.handle('again', async (_body, { project }) => (await again(project, 'the window asked'), null))
  host.items.registerKind({
    kind: 'copy',
    name: 'Copy',
    sources: ['*.txt'],
    async build(item, { project, signal }) {
      const text = await readFile(join(item.dir, 'source.txt'), 'utf8')
      const slow = /\bslow (\d+)/.exec(text)
      if (slow) await sleep(Number(slow[1]), undefined, { signal })
      if (text.includes('broken')) {
        return { ok: false, verdict: 'The source says it is broken.', problems: [{ message: 'it holds the word "broken"' }], output: 'looked at source.txt' }
      }
      await writeFile(join(await host.storage.dir(project, item.id), 'copy.txt'), text)
      const problems = text.includes('torn') ? [{ message: 'a corner is torn' }, { message: 'the paper is thin', severity: 'warning' }] : []
      return { ok: true, verdict: `Copied ${Buffer.byteLength(text)} bytes.`, problems, output: 'copied source.txt to copy.txt' }
    }
  })
}
