// The example's library, a small one that shows what a toolkit's catalogue is: stock the toolkit brings, searched by a
// person in the Shelf room and by the agent with a read-only tool. One entry is a family, made at a size that is asked
// for, which `describe` says in words. A library holds nothing the person made and writes nothing of a project.

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LibraryEntry, MainHost } from '@molda/sdk'

/** The family of the library: a sheet, which `describe` gives the parameters of. */
const SHEET: LibraryEntry = {
  id: 'sheet',
  name: 'Sheet',
  line: 'A flat rectangle of stock, made at the width and height you ask for.',
  group: 'Stock'
}

/** How many more entries than the sheet there are: none, unless a run asks for them to show what a long list does. */
function extras(): LibraryEntry[] {
  const count = Number.parseInt(process.env.MOLDA_EXAMPLE_LIBRARY_ENTRIES ?? '', 10)
  return Array.from({ length: Number.isSafeInteger(count) && count > 0 ? Math.min(count, 500) : 0 }, (_, n) => ({
    id: `strip-${n + 1}`,
    name: `Strip ${n + 1}`,
    line: `A narrow strip of stock, number ${n + 1}.`,
    group: 'Strips'
  }))
}

const everything = (): LibraryEntry[] => [SHEET, ...extras()]

/** The words of an entry, which a person reads and the agent is given. */
const WORDS: Record<string, string> = {
  sheet: [
    'A flat rectangle of stock, the one family of the example library.',
    'Parameters:',
    '- width, in millimetres, 10 to 500',
    '- height, in millimetres, 10 to 500',
    'Both are given to the nearest millimetre.'
  ].join('\n')
}

/** What a run that asks for long words gets after the sheet's own: many lines, and one with no place to break. */
function longer(): string {
  if (process.env.MOLDA_EXAMPLE_LIBRARY_LONG !== '1') return ''
  const lines = Array.from({ length: 60 }, (_, n) => `- note ${n + 1}, a line of the long words`)
  return ['', `http://example.invalid/${'z'.repeat(200)}`, ...lines, 'The last line of the long words.'].join('\n')
}

const USE: Record<string, string> = {
  sheet: 'Make a sheet of the library at the width and height asked, each in millimetres from 10 to 500. The example toolkit makes none itself: this shows what an entry for a toolkit that does is.'
}

export function registerLibrary(host: MainHost): void {
  host.library.register({
    id: 'stock',
    name: 'Stock',
    search: async (query, { limit }) => {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean)
      const matched = everything().filter((entry) => words.every((word) => `${entry.name} ${entry.line}`.toLowerCase().includes(word)))
      return { entries: matched.slice(0, limit), more: Math.max(0, matched.length - limit) }
    },
    describe: async (entryId) => {
      const entry = everything().find((one) => one.id === entryId)
      if (!entry) throw new Error(`The stock has no entry ${JSON.stringify(entryId)}.`)
      return {
        words: (WORDS[entryId] ?? `${entry.name}. ${entry.line}`) + (entryId === SHEET.id ? longer() : ''),
        use: USE[entryId] ?? `Take ${entry.name} from the stock, as it is.`
      }
    },
    // A family is drawn at a size the toolkit picks: the sheet at 80 by 50.
    preview: async (entryId, out, signal) => {
      if (!everything().some((one) => one.id === entryId)) return null
      const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50" viewBox="0 0 80 50"><rect x="2" y="2" width="76" height="46" fill="#9bb7d4" stroke="#33506e" stroke-width="2"/></svg>'
      await writeFile(join(out, 'preview.svg'), drawing, { signal })
      return { image: join(out, 'preview.svg') }
    }
  })
}
