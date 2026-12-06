import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { version } from '../../../package.json'
import { buildPlugin, PLUGIN_NAME } from './skills'

let root: string
let into: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda skills-')))
  into = join(root, 'agent', 'plugin')
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function put(path: string, text = 'x'): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), text)
}
const agentFile = (name: string): string => `---\nname: ${name}\ndescription: Does ${name}.\nmodel: haiku\n---\nDo it.\n`

/** Every file of the plugin, by its path in it. */
const built = (): string[] =>
  readdirSync(into, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => join(e.parentPath, e.name).slice(into.length + 1))
    .sort()

const one = (id: string, extra: { skill?: string; agents?: string } = { skill: 'skill' }) => ({ id, dir: join(root, id), ...extra })

test('two toolkits with skills give skills/<id>-<folder>/SKILL.md and the list of names', async () => {
  await put('alpha/skill/notes/SKILL.md', '# Notes')
  await put('alpha/skill/notes/reference/more.md')
  await put('alpha/skill/draw/SKILL.md')
  await put('alpha/skill/not-a-skill/readme.md')
  await put('alpha/skill/loose.md')
  await put('beta/words/notes/SKILL.md')
  const plugin = await buildPlugin([one('alpha'), one('beta', { skill: 'words' })], into, { subagents: true })
  expect(PLUGIN_NAME).toBe('molda')
  expect(plugin).toEqual({ dir: into, name: 'molda', skills: ['alpha-draw', 'alpha-notes', 'beta-notes'], agents: [] })
  expect(built()).toEqual([
    '.claude-plugin/plugin.json',
    'skills/alpha-draw/SKILL.md',
    'skills/alpha-notes/SKILL.md',
    'skills/alpha-notes/reference/more.md',
    'skills/beta-notes/SKILL.md'
  ])
  expect(JSON.parse(readFileSync(join(into, '.claude-plugin/plugin.json'), 'utf8'))).toEqual({ name: 'molda', version })
  expect(readFileSync(join(into, 'skills/alpha-notes/SKILL.md'), 'utf8')).toBe('# Notes')
})

test("its folders are the person's alone", async () => {
  await put('alpha/skill/notes/SKILL.md')
  await buildPlugin([one('alpha')], into, { subagents: true })
  expect(statSync(join(root, 'agent')).mode & 0o777).toBe(0o700)
})

test('replaces the folder whole each time, and removes it when there is nothing to give', async () => {
  await put('alpha/skill/notes/SKILL.md')
  await put('agent/plugin/skills/old/SKILL.md')
  await put('agent/plugin/left.txt')
  await buildPlugin([one('alpha')], into, { subagents: true })
  expect(built()).toEqual(['.claude-plugin/plugin.json', 'skills/alpha-notes/SKILL.md'])
  expect(await buildPlugin([], into, { subagents: true })).toBeNull()
  expect(existsSync(into)).toBe(false)
})

test('a link where the folder goes is replaced, and what it led to is left alone', async () => {
  await put('alpha/skill/notes/SKILL.md')
  await put('precious/keep.txt')
  await mkdir(join(root, 'agent'))
  await symlink(join(root, 'precious'), into)
  await buildPlugin([one('alpha')], into, { subagents: true })
  expect(readdirSync(join(root, 'precious'))).toEqual(['keep.txt'])
  expect(built()).toContain('skills/alpha-notes/SKILL.md')
})

test('a link inside a skill folder is not followed and not copied', async () => {
  await put('secret/key.txt')
  await put('alpha/skill/notes/SKILL.md')
  await symlink(join(root, 'secret'), join(root, 'alpha/skill/notes/folder'))
  await symlink(join(root, 'secret/key.txt'), join(root, 'alpha/skill/notes/file.txt'))
  // A skill folder that is a link, and one whose SKILL.md is.
  await put('secret/SKILL.md')
  await symlink(join(root, 'secret'), join(root, 'alpha/skill/linked'))
  await mkdir(join(root, 'alpha/skill/hollow'))
  await symlink(join(root, 'secret/SKILL.md'), join(root, 'alpha/skill/hollow/SKILL.md'))
  // The folder of skills reached through a link.
  await mkdir(join(root, 'beta'))
  await symlink(join(root, 'alpha/skill'), join(root, 'beta/skill'))
  const plugin = await buildPlugin([one('alpha'), one('beta')], into, { subagents: true })
  expect(plugin?.skills).toEqual(['alpha-notes'])
  expect(built()).toEqual(['.claude-plugin/plugin.json', 'skills/alpha-notes/SKILL.md'])
})

test('two skills that would share a name are not mixed: the second is left out and said', async () => {
  await put('a/skill/b-c/SKILL.md', 'first')
  await put('a-b/skill/c/SKILL.md', 'second')
  const logged: string[] = []
  const plugin = await buildPlugin([one('a'), one('a-b')], into, { subagents: true, log: (id, message) => logged.push(`${id}: ${message}`) })
  expect(plugin?.skills).toEqual(['a-b-c'])
  expect(readFileSync(join(into, 'skills/a-b-c/SKILL.md'), 'utf8')).toBe('first')
  expect(logged).toEqual(["a-b: the skill c is left out: another toolkit's is named a-b-c already"])
})

test('no skills and no agents gives null', async () => {
  await mkdir(join(root, 'alpha/skill'), { recursive: true })
  expect(await buildPlugin([one('alpha'), one('beta', {})], into, { subagents: true })).toBeNull()
  expect(existsSync(into)).toBe(false)
})

test('agents land at agents/<toolkit id>/<name>.md and are returned as molda:<toolkit id>:<name>', async () => {
  await put('alpha/agents/counter.md', agentFile('counter'))
  await put('alpha/agents/broken.md', 'no frontmatter')
  await put('beta/agents/counter.md', agentFile('counter'))
  const plugin = await buildPlugin([one('alpha', { agents: 'agents' }), one('beta', { agents: 'agents' })], into, { subagents: true })
  expect(plugin).toEqual({ dir: into, name: 'molda', skills: [], agents: ['molda:alpha:counter', 'molda:beta:counter'] })
  expect(built()).toEqual(['.claude-plugin/plugin.json', 'agents/alpha/counter.md', 'agents/beta/counter.md'])
  expect(readFileSync(join(into, 'agents/alpha/counter.md'), 'utf8')).toBe(agentFile('counter'))
})

test('with subagents false no agent is copied and agents is []', async () => {
  await put('alpha/agents/counter.md', agentFile('counter'))
  await put('alpha/skill/notes/SKILL.md')
  const plugin = await buildPlugin([one('alpha', { skill: 'skill', agents: 'agents' })], into, { subagents: false })
  expect(plugin?.agents).toEqual([])
  expect(built()).toEqual(['.claude-plugin/plugin.json', 'skills/alpha-notes/SKILL.md'])
  expect(await buildPlugin([one('alpha', { agents: 'agents' })], into, { subagents: false })).toBeNull()
})
