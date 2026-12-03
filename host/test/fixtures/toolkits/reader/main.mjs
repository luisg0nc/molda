// A toolkit for the tests whose items read other items. A note's `reads.txt` names the items it reads, one id to a
// line, and its build writes down the number of each build it was handed. A slow item's builds are long: each says
// what it is doing and ends only when its signal aborts.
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
    sources: ['slow.txt'],
    create: () => ({ 'slow.txt': '' }),
    build(_item, { signal, progress }) {
      progress('solving', 0.5)
      return new Promise((_resolve, reject) => {
        const stopped = () => reject(new Error('Stopped.'))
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
