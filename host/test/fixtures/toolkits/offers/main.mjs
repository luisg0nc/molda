// A fixture of two toolkits that know one folder: it knows what the example does, a folder with a `notes.txt`, and
// offers its folders that hold a `note.md` as sheets of its own, under the same ids. It adopts nothing but a line.

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function activate(host) {
  host.items.registerKind({ kind: 'sheet', name: 'Sheet' })
  host.folders.recognize(async (dir) => {
    if (!existsSync(join(dir, 'notes.txt'))) return null
    const items = readdirSync(dir, { withFileTypes: true })
      .filter((one) => one.isDirectory() && /^[a-z][a-z0-9-]*$/.test(one.name) && existsSync(join(dir, one.name, 'note.md')))
      .map((one) => ({ id: one.name, kind: 'sheet' }))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
    if (items.length === 0) return null
    return {
      says: 'The same folder, as sheets',
      items,
      skipped: [],
      adopt: async () => ({ entries: [], marks: [], frames: {}, lines: ['Sheets brought in.'] })
    }
  })
}
