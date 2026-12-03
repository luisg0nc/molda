// The manual's pages that are written elsewhere in the repository: each toolkit's chapter, the guide, and what the
// app's notice says about installing.
import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'

export const collections = {
  chapters: defineCollection({ loader: glob({ base: '../toolkits', pattern: '*/manual/index.md', generateId: ({ entry }) => entry.split('/')[0] }) }),
  docs: defineCollection({ loader: glob({ base: '../docs', pattern: ['toolkits.md', 'manual/install.md'], generateId: ({ entry }) => entry.replace(/\.md$/, '') }) })
}
