import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { AGENT_FIELDS, readAgents } from './agents'

let root: string
let folder: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-agents-')))
  folder = join(root, 'agents')
  await mkdir(folder)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const WHOLE = ['name: counter', 'description: Counts the words of a text.', 'model: haiku']
const file = (lines: string[] = WHOLE, body = 'Count the words.\n'): string => `---\n${lines.join('\n')}\n---\n${body}`
const write = (name: string, text: string): Promise<void> => writeFile(join(folder, name), text)
const read = () => readAgents(root, 'agents')

test('a whole file is read: name, description, model', async () => {
  await write('counter.md', file())
  expect(await read()).toEqual({
    agents: [{ name: 'counter', description: 'Counts the words of a text.', model: 'haiku', file: join(folder, 'counter.md') }],
    problems: []
  })
})

test('every allowed field may be there, with lines that end either way', async () => {
  expect(AGENT_FIELDS).toEqual(['name', 'description', 'model', 'effort', 'maxTurns', 'tools', 'disallowedTools', 'skills'])
  const all = [...WHOLE, 'effort: low', 'maxTurns: 3', 'tools: mcp__molda__example_echo', 'disallowedTools: [Bash]', 'skills: []']
  await write('counter.md', file(all).replaceAll('\n', '\r\n'))
  expect((await read()).problems).toEqual([])
  expect((await read()).agents).toHaveLength(1)
})

const changed: Record<string, string> = {
  'hooks: {}': file([...WHOLE, 'hooks: {}']),
  'permissionMode: x': file([...WHOLE, 'permissionMode: x']),
  'name: other': file(['name: other', ...WHOLE.slice(1)]),
  '(no model)': file(WHOLE.slice(0, 2)),
  '(empty body)': file(WHOLE, '  \n\n'),
  '(no frontmatter)': 'Count the words.\n',
  '(frontmatter never closed)': '---\nname: counter\n',
  '(broken YAML)': file(['name: counter', 'description: a: b: c', 'model: haiku']),
  '(a list for frontmatter)': file(['- name']),
  '(no description)': file(['name: counter', 'model: haiku']),
  '(a long description)': file(['name: counter', `description: ${'d'.repeat(301)}`, 'model: haiku']),
  '(a description of two lines)': file(['name: counter', 'description: |', '  one', '  two', 'model: haiku']),
  '(a model that is a number)': file([...WHOLE.slice(0, 2), 'model: 3'])
}

test.each([
  ['hooks: {}', /hooks is not allowed/],
  ['permissionMode: x', /permissionMode is not allowed/],
  ['name: other', /name must be counter/],
  ['(no model)', /model/],
  ['(empty body)', /says nothing/],
  ['(no frontmatter)', /frontmatter/],
  ['(frontmatter never closed)', /frontmatter/],
  ['(broken YAML)', /YAML/],
  ['(a list for frontmatter)', /frontmatter/],
  ['(no description)', /description must be 1 to 300 characters on one line/],
  ['(a long description)', /description/],
  ['(a description of two lines)', /description/],
  ['(a model that is a number)', /model/]
])('refused with %s', async (change, why) => {
  await write('counter.md', changed[change])
  const { agents, problems } = await read()
  expect(agents).toEqual([])
  expect(problems).toHaveLength(1)
  expect(problems[0]).toMatch(why)
  expect(problems[0].startsWith('counter.md: ')).toBe(true)
  expect(problems[0]).not.toContain('\n')
})

test('the field it will not take is said as the plan says it', async () => {
  await write('counter.md', changed['hooks: {}'])
  expect((await read()).problems).toEqual(['counter.md: the field hooks is not allowed'])
})

test.each(['Counter', 'c', '1st', 'has_underscore', `a${'b'.repeat(31)}`])('a file named %s.md names no sub-agent', async (name) => {
  await write(`${name}.md`, file([`name: ${name}`, ...WHOLE.slice(1)]))
  const { agents, problems } = await read()
  expect(agents).toEqual([])
  expect(problems[0]).toMatch(/2 to 31 small letters/)
})

test('one bad file leaves the good one beside it', async () => {
  await write('counter.md', file())
  await write('another.md', file(['name: another', 'description: No model.']))
  const { agents, problems } = await read()
  expect(agents.map((a) => a.name)).toEqual(['counter'])
  expect(problems).toEqual(['another.md: the field model is missing: name the model that runs it'])
})

test('a link and a subfolder are not read', async () => {
  await writeFile(join(root, 'elsewhere.md'), file(['name: linked', ...WHOLE.slice(1)]))
  await symlink(join(root, 'elsewhere.md'), join(folder, 'linked.md'))
  await mkdir(join(folder, 'deeper.md'))
  await writeFile(join(folder, 'deeper.md', 'counter.md'), file())
  await write('notes.txt', 'not a sub-agent')
  expect(await read()).toEqual({ agents: [], problems: [] })
})

test('a folder reached through a link is not read, and one that is not there is said', async () => {
  await write('counter.md', file())
  await symlink(folder, join(root, 'linked'))
  expect(await readAgents(root, 'linked')).toEqual({ agents: [], problems: ['linked: is not a folder of the toolkit, or a link is on the way to it'] })
  expect(await readAgents(root, 'nothing')).toEqual({ agents: [], problems: ['nothing: is not a folder of the toolkit, or a link is on the way to it'] })
  expect(await readAgents(join(root, 'agents'), '..')).toMatchObject({ agents: [] })
})

test("the toolkit's own folder may be a link, as an author's is", async () => {
  await write('counter.md', file())
  const link = `${root}-link`
  await symlink(root, link)
  try {
    expect((await readAgents(link, './agents')).agents).toHaveLength(1)
  } finally {
    await rm(link)
  }
})
