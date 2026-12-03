// A toolkit whose bundle carries a zod of its own, as every toolkit's does: `zodCopy.test.ts` bundles this file once
// with each version it holds the host to. Every shape here is made by that copy and read by the host's.

import { z } from 'zod'

const { major, minor, patch } = z.core.version
export const zodVersion = `${major}.${minor}.${patch}`

/** What the host has run the toolkit's functions with. */
export const ran = []

export function activate(host) {
  host.tools.register({
    name: 'shapes',
    description: 'Takes one of each',
    input: {
      text: z.string().max(10).describe('What to say'),
      times: z.number().int().min(1).max(5).default(2).describe('How often'),
      style: z.enum(['plain', 'list']).optional(),
      at: z.object({ x: z.number(), y: z.number().default(0) }).optional(),
      tags: z.array(z.string()).default([]),
      even: z.number().refine((n) => n % 2 === 0, 'must be even').optional(),
      shout: z.string().transform((words) => words.toUpperCase()).optional()
    },
    run: (input) => {
      ran.push(input)
      return { text: 'ran' }
    }
  })

  host.items.registerKind({
    kind: 'note',
    name: 'Note',
    createInput: {
      title: z.string().min(1).describe('Its title'),
      lines: z.number().int().default(3).describe('How many lines')
    },
    create: (_item, { input }) => {
      ran.push(input)
      return { 'note.md': `# ${input.title}\n` }
    }
  })

  host.brief.registerCheck({
    id: 'near',
    kind: 'note',
    name: 'Near',
    description: 'A fixture',
    // Read through its wrappers, which the host does on the schema's own definition.
    refs: ['at', 'also'],
    input: {
      at: z.string().describe('A ref'),
      also: z.array(z.string()).optional(),
      mm: z.number().positive().default(1)
    },
    run: async () => ({ state: 'passing', words: 'Passing' })
  })

  host.exports.register({
    id: 'words',
    kind: 'note',
    name: 'Its words',
    line: 'One text file',
    options: {
      capitals: z.boolean().default(false).describe('In capitals'),
      times: z.number().int().min(1).max(5).default(2).describe('Times'),
      width: z.number().default(1.5).describe('Width'),
      style: z.enum(['plain', 'list']).default('plain').describe('Style')
    },
    make: async () => ({ verdict: 'Made', files: ['words.txt'] })
  })

  host.views.captureOptions('note', 'text', { lines: z.number().int().min(1).max(40).optional() })
}

/** What the host must refuse: a check that names as a ref what is none. */
export function registerBadRefs(host) {
  host.brief.registerCheck({
    id: 'wrong',
    kind: 'note',
    name: 'Wrong',
    description: 'A fixture',
    refs: ['mm'],
    input: { mm: z.number().optional() },
    run: async () => ({ state: 'passing', words: 'Passing' })
  })
}
