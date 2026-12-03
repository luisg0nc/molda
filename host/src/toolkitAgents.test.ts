// A sub-agent may be given tools of MOLDA's own only if they read, and `build_wait`: it does not see the
// conversation, so it writes nothing of the brief, the links, the items or what the person sees. This reads the
// sub-agent files of every toolkit here, as files.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'
import { EMPTY_LOCK, lockIsEmpty } from '../../scripts/lock-words.mjs'
import { readAgents } from './main/toolkits/agents'
import { READ_ONLY_HOST_TOOLS } from './main/mcp/readOnly'

const ROOT = resolve(__dirname, '../..')
const ALLOWED: readonly string[] = [...READ_ONLY_HOST_TOOLS, 'build_wait']

const toolkits = readdirSync(join(ROOT, 'toolkits'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(ROOT, 'toolkits', entry.name, 'toolkit.json')))
  .map((entry) => {
    const dir = join(ROOT, 'toolkits', entry.name)
    return { dir, ...(JSON.parse(readFileSync(join(dir, 'toolkit.json'), 'utf8')) as { id: string; agents?: string }) }
  })

const ids = toolkits.map((toolkit) => toolkit.id)

/**
 * What is wrong with the tools a sub-agent's file names. A tool of MOLDA's that does not begin with a toolkit's id and
 * `_` is taken for the host's, so one the host does not have yet is refused too.
 */
function wrongTools(text: string): string[] {
  const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  const fields = (frontmatter === undefined ? null : parse(frontmatter)) as { tools?: unknown } | null
  // With no list, the sub-agent is given every tool the session has.
  const unlisted = fields?.tools ? [] : ['no tools field']
  const named = [...text.matchAll(/mcp__molda(?![a-z0-9-])(?:__([A-Za-z0-9_*]*))?/g)]
  return [
    ...unlisted,
    ...named
      .filter(([, name]) => !name || name.includes('*') || !(ALLOWED.includes(name) || ids.some((id) => name.startsWith(`${id}_`))))
      .map(([all]) => all)
  ]
}

const agent = (tools: string, body = 'Do it.'): string => `---\nname: a\ndescription: Does it.\nmodel: haiku\ntools: ${tools}\n---\n${body}\n`

describe('the guard', () => {
  test('takes the tools that read, build_wait, a toolkit\'s own and others than MOLDA\'s', () => {
    expect(wrongTools(agent('Read, Edit, mcp__molda__brief, mcp__molda__library, mcp__molda__build_wait, mcp__molda__example_echo'))).toEqual([])
  })

  test.each([
    'mcp__molda__entry_add',
    'mcp__molda__item_new',
    'mcp__molda__item_remove',
    'mcp__molda__link_remove',
    'mcp__molda__mark_resolve',
    'mcp__molda__select',
    'mcp__molda__show',
    'mcp__molda__export',
    'mcp__molda__shelf_put',
    'mcp__molda__brief_check',
    // All of MOLDA's tools at once.
    'mcp__molda',
    'mcp__molda__*',
    'mcp__molda__example_*'
  ])('refuses %s', (tool) => {
    expect(wrongTools(agent(`Read, ${tool}`))).toEqual([tool])
  })

  test('refuses one named in the text', () => {
    expect(wrongTools(agent('Read', 'Then call mcp__molda__entry_add.'))).toEqual(['mcp__molda__entry_add'])
  })

  test('refuses a file that lists no tools, which is given them all', () => {
    expect(wrongTools('---\nname: a\ndescription: Does it.\nmodel: haiku\n---\nDo it.\n')).toEqual(['no tools field'])
  })
})

test("no sub-agent of a toolkit here is given a tool of the host's that does more than read", () => {
  const files = toolkits.flatMap(({ dir, agents }) => {
    const folder = join(dir, agents ?? 'agents')
    return existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.md')).map((name) => join(folder, name)) : []
  })
  // Fails rather than pass on nothing if the walk ever looks in the wrong place.
  expect(files).toContain(join(ROOT, 'toolkits/example/agents/counter.md'))
  // With an exactly empty lock and no other toolkit here, the example's is all there is to walk, and that is said.
  // Written past vitest, which keeps a passing test's console to itself.
  if (lockIsEmpty(ROOT) && ids.every((id) => id === 'example')) process.stdout.write(`Only the example's sub-agents were walked: ${EMPTY_LOCK}.\n`)
  else expect(files.length, 'no toolkit but the example has a sub-agent here').toBeGreaterThan(1)
  expect(files.flatMap((file) => wrongTools(readFileSync(file, 'utf8')).map((tool) => `${file}: ${tool}`))).toEqual([])
})

test("MOLDA's own loader takes every sub-agent of every toolkit here", async () => {
  for (const { dir, agents } of toolkits) {
    if (agents !== undefined) expect((await readAgents(dir, agents)).problems, dir).toEqual([])
  }
})
