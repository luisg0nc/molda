// A toolkit's sub-agents: one `<name>.md` each, YAML frontmatter and, as the body, its system prompt. A file that is
// not whole is left out and said; the toolkit loads all the same. A sub-agent may be given only the fields of
// AGENT_FIELDS: others (hooks, a permission mode, servers of its own) would reach past what a toolkit is trusted with
// here. No link is followed.

import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { said } from '../../shared/within'

export const AGENT_FIELDS = ['name', 'description', 'model', 'effort', 'maxTurns', 'tools', 'disallowedTools', 'skills']

const NAME = /^[a-z][a-z0-9-]{1,30}$/
const LONGEST_DESCRIPTION = 300
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/

export interface AgentFile {
  name: string
  description: string
  model: string
  /** The file's path. */
  file: string
}

/**
 * The folder a manifest names inside the toolkit, when every step of the way to it is a folder of its own; null for one
 * that is not there, or is reached through a link. The toolkit's own folder may be a link (an author's working copy).
 */
export async function folderInside(toolkitDir: string, folder: string): Promise<string | null> {
  let path = toolkitDir
  for (const name of folder.split('/').filter((part) => part !== '' && part !== '.')) {
    if (name === '..') return null
    path = join(path, name)
    if (!(await lstat(path).then((s) => s.isDirectory(), () => false))) return null
  }
  return path
}

/** Why the file is no sub-agent, or what it says of one. */
function readAgent(stem: string, text: string): Omit<AgentFile, 'file'> | string {
  if (!NAME.test(stem)) return "the file's name must be 2 to 31 small letters, digits or hyphens, a letter first, then .md"
  const parts = FRONTMATTER.exec(text)
  if (!parts) return 'it has no frontmatter: it begins with a line ---, and another closes it'
  let fields: unknown
  try {
    fields = parse(parts[1])
  } catch (e) {
    return `its frontmatter is not YAML: ${said(e).split('\n')[0]}`
  }
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return 'its frontmatter must be fields, such as name: and model:'
  const other = Object.keys(fields).find((key) => !AGENT_FIELDS.includes(key))
  if (other !== undefined) return `the field ${other.replace(/\s+/g, ' ')} is not allowed`
  const { name, description, model } = fields as Record<string, unknown>
  if (name !== stem) return `name must be ${stem}, as the file is named`
  if (typeof description !== 'string' || !description.trim() || description.trim().length > LONGEST_DESCRIPTION || /[\n\r\u2028\u2029]/.test(description.trim())) {
    return `description must be 1 to ${LONGEST_DESCRIPTION} characters on one line`
  }
  if (typeof model !== 'string' || !model.trim()) return 'the field model is missing: name the model that runs it'
  if (!parts[2].trim()) return 'it says nothing under its frontmatter: that is its system prompt'
  return { name: stem, description: description.trim(), model: model.trim() }
}

/** The sub-agents in a toolkit's folder of them, by name, and one line for each file refused. It does not reject. */
export async function readAgents(toolkitDir: string, folder: string): Promise<{ agents: AgentFile[]; problems: string[] }> {
  const agents: AgentFile[] = []
  const problems: string[] = []
  const root = await folderInside(toolkitDir, folder)
  if (root === null) return { agents, problems: [`${folder}: is not a folder of the toolkit, or a link is on the way to it`] }
  let names: string[]
  try {
    // A link is no file here, whatever it leads to.
    names = (await readdir(root, { withFileTypes: true })).filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.')).map((e) => e.name)
  } catch (e) {
    return { agents, problems: [`${folder}: could not be read: ${said(e)}`] }
  }
  for (const entry of names.sort()) {
    const file = join(root, entry)
    const read = await readFile(file, 'utf8').then(
      (text) => readAgent(entry.slice(0, -'.md'.length), text),
      (e: NodeJS.ErrnoException) => `it could not be read (${e.code})`
    )
    if (typeof read === 'string') problems.push(`${entry}: ${read}`)
    else agents.push({ ...read, file })
  }
  return { agents, problems }
}
