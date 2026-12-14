// A toolkit for the tests whose items read other items. A note's `reads.txt` names the items it reads, one id to a
// line, and its build writes down the number of each build it was handed. A slow item's builds are long, one at a time:
// each says what it is doing, and ends when its signal aborts, or well once a file `finish` is in the item's folder. Then,
// where its `asks.txt` names another item, it asks the host for that item, where it stands and the folder of its newest
// build first.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function listed(dir) {
  const words = await readFile(join(dir, 'reads.txt'), 'utf8')
  return words.split('\n').map((line) => line.trim()).filter(Boolean)
}

export function activate(host) {
  host.items.registerKind({
    kind: 'slow',
    name: 'Slow item',
    long: true,
    atOnce: 1,
    sources: ['slow.txt'],
    create: () => ({ 'slow.txt': '' }),
    build(item, { signal, progress, project }) {
      progress('solving', 0.5)
      // What it asks of the project as it ends, which may have been closed by then.
      const finish = async () => {
        const id = (await readFile(join(item.dir, 'asks.txt'), 'utf8').catch(() => '')).trim()
        if (!id) return { ok: true, verdict: 'Solved.' }
        const other = host.items.get(project, id)
        const [last] = host.builds.latest(project, id)
        const out = last ? host.builds.out(project, id, last.number) : null
        if (!other || !out || !existsSync(out)) return { ok: false, verdict: `${id} has no build to read.` }
        const frame = host.items.frame(project, id)
        return { ok: true, verdict: `Solved with ${other.id} #${last.number} at ${frame ? frame.position.join(', ') : 'no place'}.` }
      }
      return new Promise((resolve, reject) => {
        const look = setInterval(() => {
          if (!existsSync(join(item.dir, 'finish'))) return
          clearInterval(look)
          finish().then(resolve, reject)
        }, 100)
        const stopped = () => {
          clearInterval(look)
          reject(new Error('Stopped.'))
        }
        if (signal.aborted) stopped()
        else signal.addEventListener('abort', stopped, { once: true })
      })
    }
  })
  host.items.registerKind({
    kind: 'note',
    name: 'Reading note',
    sources: ['reads.txt'],
    create: () => ({ 'reads.txt': '' }),
    reads: async (item) => ({ items: await listed(item.dir) }),
    async build(_item, { out, reads }) {
      const handed = Object.entries(reads).map(([id, { number }]) => `${id} #${number}`)
      await writeFile(join(out, 'handed.json'), JSON.stringify(handed))
      return { ok: true, verdict: handed.length > 0 ? `Read ${handed.join(', ')}.` : 'Read nothing.' }
    }
  })
}
