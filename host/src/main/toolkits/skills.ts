// The plugin a session's Claude Code is given with `--plugin-dir`: the skills and sub-agents of the toolkits that are
// loaded, copied into a folder of MOLDA's own. Plain files and folders only: no link is followed or copied. Nothing is
// installed in the person's Claude Code.

import { copyFile, lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { version } from '../../../package.json'
import { APP } from '../../shared/app'
import { said } from '../../shared/within'
import { folderInside, readAgents } from './agents'

export const PLUGIN_NAME = APP.name

export interface PluginToolkit {
  id: string
  dir: string
  /** The folder inside the toolkit of its skills, and that of its sub-agents (`toolkit.json`). */
  skill?: string
  agents?: string
}

export interface Plugin {
  dir: string
  name: string
  /** Each skill by its name in the plugin: `<toolkit id>-<skill folder>`. */
  skills: string[]
  /** Each sub-agent as Claude Code names it: `molda:<toolkit id>:<name>`. */
  agents: string[]
}

const entriesOf = async (folder: string) => (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))
const isFile = (path: string): Promise<boolean> => lstat(path).then((s) => s.isFile(), () => false)

async function copyPlain(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true })
  for (const entry of await entriesOf(from)) {
    if (entry.isDirectory()) await copyPlain(join(from, entry.name), join(to, entry.name))
    else if (entry.isFile()) await copyFile(join(from, entry.name), join(to, entry.name))
  }
}

/**
 * Makes the plugin in `into`, which is replaced whole, or gives null when the toolkits have nothing for one. What of a
 * toolkit cannot be copied is left out and logged: the rest is made.
 */
export async function buildPlugin(
  toolkits: PluginToolkit[],
  into: string,
  opts: { subagents: boolean; log?(id: string, message: string): void }
): Promise<Plugin | null> {
  // A link here is removed, and what it leads to is left alone.
  await rm(into, { recursive: true, force: true })
  // The person's alone to read, as the folder it is in (`sessions/manager.ts`).
  await mkdir(into, { recursive: true, mode: 0o700 })
  const skills: string[] = []
  const agents: string[] = []

  for (const { id, dir, skill, agents: agentsFolder } of toolkits) {
    if (skill !== undefined) {
      try {
        const root = await folderInside(dir, skill)
        if (root === null) throw new Error(`${skill} is not a folder of the toolkit, or a link is on the way to it`)
        for (const entry of await entriesOf(root)) {
          if (!entry.isDirectory() || entry.name.startsWith('.') || !(await isFile(join(root, entry.name, 'SKILL.md')))) continue
          const name = `${id}-${entry.name}`
          if (skills.includes(name)) {
            opts.log?.(id, `the skill ${entry.name} is left out: another toolkit's is named ${name} already`)
            continue
          }
          const to = join(into, 'skills', name)
          try {
            await copyPlain(join(root, entry.name), to)
            skills.push(name)
          } catch (e) {
            await rm(to, { recursive: true, force: true })
            opts.log?.(id, `the skill ${entry.name} is left out: ${said(e)}`)
          }
        }
      } catch (e) {
        opts.log?.(id, `its skills are left out: ${said(e)}`)
      }
    }
    if (opts.subagents && agentsFolder !== undefined) {
      for (const agent of (await readAgents(dir, agentsFolder)).agents) {
        try {
          await mkdir(join(into, 'agents', id), { recursive: true })
          await copyFile(agent.file, join(into, 'agents', id, `${agent.name}.md`))
          agents.push(`${PLUGIN_NAME}:${id}:${agent.name}`)
        } catch (e) {
          opts.log?.(id, `the sub-agent ${agent.name} is left out: ${said(e)}`)
        }
      }
    }
  }

  if (!skills.length && !agents.length) {
    await rm(into, { recursive: true, force: true })
    return null
  }
  await mkdir(join(into, '.claude-plugin'))
  await writeFile(join(into, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: PLUGIN_NAME, version }, null, 2)}\n`)
  return { dir: into, name: PLUGIN_NAME, skills: skills.sort(), agents }
}
