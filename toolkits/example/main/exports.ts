// The example's exports: what a person takes out of the app from a build of a note. Each is made from the build's copy
// of the note, never from the item's folder, which may have changed since.

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CheckBuild, MainHost } from '@molda/sdk'
import { z } from 'zod'

const noteOf = (build: CheckBuild, signal: AbortSignal): Promise<string> => readFile(join(build.out, 'note.md'), { encoding: 'utf8', signal })

/** The `## ` sections of a note, each with an id made of its heading, which is also its file's name. */
function sectionsOf(note: string): Array<{ id: string; name: string; text: string }> {
  return note
    .split(/^## +/m)
    .slice(1)
    .flatMap((part) => {
      const [heading = '', ...body] = part.trimEnd().split('\n')
      const id = heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      return id === '' ? [] : [{ id, name: heading.trim(), text: `${heading.trim()}\n${body.join('\n')}\n` }]
    })
}

export function registerExports(host: MainHost): void {
  // One file, with an option, and advice that suggests saving it.
  host.exports.register({
    id: 'words',
    kind: 'note',
    name: 'Words',
    line: 'The words of the note, in note.txt',
    options: { capitals: z.boolean().default(false).describe('In capitals') },
    advice: async () => ({ line: 'One text file of the whole note.', suggest: { options: { capitals: false }, pieces: 'all' } }),
    make: async (_item, { capitals }, { build, out, signal }) => {
      const note = await noteOf(build, signal)
      await writeFile(join(out, 'note.txt'), capitals ? note.toUpperCase() : note, { signal })
      return { verdict: 'Wrote the words.', files: ['note.txt'] }
    }
  })

  // A file for each piece the person ticks. Their names carry no build number: they are the same from build to build.
  host.exports.register({
    id: 'sections',
    kind: 'note',
    name: 'Sections',
    line: 'A text file for each section of the note',
    options: {},
    pieces: async (_item, { build, signal }) => sectionsOf(await noteOf(build, signal)).map(({ id, name }) => ({ id, name })),
    make: async (_item, _options, { build, out, pieces, signal }) => {
      const wanted = sectionsOf(await noteOf(build, signal)).filter((one) => pieces.includes(one.id))
      for (const one of wanted) await writeFile(join(out, `${one.id}.txt`), one.text, { signal })
      return { verdict: `Wrote ${wanted.length} ${wanted.length === 1 ? 'section' : 'sections'}.`, files: wanted.map((one) => `${one.id}.txt`) }
    }
  })
}
