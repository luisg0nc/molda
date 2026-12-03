// What MOLDA adds to the system prompt of the agent it starts. It is read on every turn, so it is short; what a
// toolkit has to say at length is for its skills and the `project` tool.

import { APP, APP_TITLE, TOOL_PREFIX, toolName } from '../shared/app'

/** The most the prompt may be, in characters, before what it says of sub-agents. */
const MAX_CHARS = 1100
/** The most that part may be. */
const MAX_AGENT_CHARS = 1200

const INTRO = [
  `You are working inside ${APP_TITLE}, a desktop workbench where you build things with toolkits, in the project's folder.`,
  `${APP_TITLE}'s tools are ${TOOL_PREFIX}*. Call ${toolName('project')} to learn what this project is.`,
  `Never write into ${APP.folder}/: it is ${APP_TITLE}'s.`,
  `The brief is the project's entries: ${toolName('brief')} reads it, and you write yours with ${toolName('entry_add')}.`,
  'When you ask the person with AskUserQuestion, start a question about one item or link with its id and a colon, as in "box: Lid with screws or a snap fit?".'
].join(' ')

const NONE = 'No toolkit is loaded.'
const ALL_OFF = 'Every loaded toolkit is switched off in this project.'
const LOADED = 'Loaded toolkits:'

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()
const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`)
const unlisted = (n: number): string => `And ${n} more: ${toolName('project')} lists them.`
const unlistedAgents = (n: number): string => `And ${n} more among your sub-agents.`

const AGENTS = 'Sub-agents you may hand a narrow job to:'
const NEVER_THEIRS = "A sub-agent does not see this conversation: never hand it a choice that is the person's or that concerns more than one item."

/** The fewest characters a toolkit's line is cut to: less says nothing of it. */
const LEAST_LINE = 30
/** A sub-agent's is more than the longest full name there is (69), which is what it is called by. */
const LEAST_AGENT_LINE = 90

/**
 * One line for each entry, as `name: description`, in the room that is left: each has an equal share of it, and what a
 * shorter line leaves goes to those after it. Entries past what the room can say `least` of are counted, not named.
 */
function lines(entries: ReadonlyArray<{ name: string; description: string }>, room: number, least: number, rest: (n: number) => string): string[] {
  const all = entries.map(({ name, description }) => `${oneLine(name)}: ${oneLine(description)}`)
  // Each line costs its newline too.
  const fits = all.reduce((sum, line) => sum + Math.min(line.length, least) + 1, 0) <= room
  const shown = fits ? all.length : Math.max(0, Math.floor((room - rest(all.length).length - 1) / (least + 1)))
  let left = fits ? room : room - rest(all.length).length - 1
  const out = all.slice(0, shown).map((line, i) => {
    const said = cut(line, Math.floor(left / (shown - i)) - 1)
    left -= said.length + 1
    return said
  })
  return fits ? out : [...out, rest(all.length - shown)]
}

/** What is said of the sub-agents the session is given, each by the name it is called by. Nothing when there are none. */
function agentLines(agents: ReadonlyArray<{ name: string; description: string }>): string[] {
  if (agents.length === 0) return []
  return [AGENTS, ...lines(agents, MAX_AGENT_CHARS - AGENTS.length - NEVER_THEIRS.length - 2, LEAST_AGENT_LINE, unlistedAgents), NEVER_THEIRS]
}

/**
 * The prompt of a session, with the toolkits that are loaded and the sub-agents it is given. At most `MAX_CHARS`, and
 * `MAX_AGENT_CHARS` more for the sub-agents. `allOff` says why there is no toolkit to list: some are loaded, and the
 * project has them all switched off.
 */
export function systemPrompt(
  toolkits: Array<{ name: string; description: string }>,
  agents: Array<{ name: string; description: string }> = [],
  allOff = false
): string {
  const head = `${INTRO}\n${LOADED}`
  const said = toolkits.length === 0 ? [`${INTRO}\n${allOff ? ALL_OFF : NONE}`] : [head, ...lines(toolkits, MAX_CHARS - head.length, LEAST_LINE, unlisted)]
  return [...said, ...agentLines(agents)].join('\n')
}
