// The agent's tools for the project's brief, its links and its checks. None asks the person first. Who may change what
// is held by the brief itself (`shared/brief.ts`, `mayChange`) and by the links (`links.ts`): what they refuse is said
// to the agent in their words. Whatever is written is Claude's, stamped with the prompt it is in.

import type { EntryCheck, EntryKind, EntryScope, RequirementCheckDef } from '@molda/sdk'
import { z } from 'zod'
import { APP, toolName } from '../../shared/app'
import { AGENT_KINDS, type Entry, keptWords, KIND_WORDS, MAX_ENTRY_TEXT, MAX_OPTION, MAX_OPTIONS, MIN_OPTIONS, NONE_KEPT, type Who } from '../../shared/brief'
import { linkCheckProblem } from '../../shared/links'
import { DEFAULT_LINES_UP_MM } from '../../shared/linkChecks'
import type { ProjectInfo } from '../../shared/project'
import type { LinkEntry } from '../../shared/projectFile'
import { MAX_REF } from '../../shared/ref'
import type { Checker } from '../brief/checks'
import { scopeId } from '../brief/promptLine'
import { scopeOfQuestion } from '../brief/questions'
import type { BriefStore } from '../brief/store'
import type { Links } from '../links'
import type { PromptRow } from '../sessions/prompts'
import { HOST, type ToolRegistry } from './registry'
import { refused, type Reply, text, TOOL_TEXT_LIMIT } from './reply'

/** A requirement check a toolkit offers, as it registered it. */
export interface OfferedCheck {
  toolkit: string
  def: RequirementCheckDef
}

type Scopes = { items: ReadonlySet<string>; links: ReadonlySet<string> }

export interface BriefToolDeps {
  brief: Pick<BriefStore, 'list' | 'state' | 'add' | 'edit' | 'remove' | 'answer' | 'drop'>
  links: Pick<Links, 'add' | 'edit' | 'remove'>
  checker: Pick<Checker, 'run'>
  /** The ids of the items and of the links the project has now. */
  scopes(project: ProjectInfo): Scopes
  /** The toolkit and kind of an item `molda.json` lists. */
  itemKind(project: ProjectInfo, id: string): { toolkit: string; kind: string } | undefined
  /** The links as `molda.json` lists them. */
  linkList(project: ProjectInfo): ReadonlyArray<Pick<LinkEntry, 'id' | 'a' | 'b'>>
  /** The checks of the toolkits switched on: those of `on`, which is what a session was given, or else the file's. */
  checks(project: ProjectInfo, on?: ReadonlySet<string>): OfferedCheck[]
  /** The ids switched on for the project's session (`SessionSwitches.of`). */
  sessionToolkits?(projectId: string): ReadonlySet<string> | undefined
  /** The prompt the project's session is answering now. */
  turnNow(projectId: string): { prompt: string; conversation?: string } | undefined
  /** The project's prompts with their numbers (`listPrompts`). */
  prompts(project: ProjectInfo): Promise<PromptRow[]>
}

/** The name an item's check is asked for by. */
export const checkName = ({ toolkit, def }: OfferedCheck): string => `${toolkit}_${def.id}`

/** How long the check of an entry that was just written is waited for. */
const ADD_CHECK_MS = 20_000
/** How long `brief_check` waits. */
const CHECK_WAIT_MS = 60_000
/** The room kept, in the text of `brief`, for what is said beside the lines. */
const BESIDE_ROOM = 200
/** The most characters a line says of a toolkit check's params. */
const PARAMS_LIMIT = 500
/** The most characters `project` says of one check. */
const CHECK_LINE_LIMIT = 700

const cut = (words: string, most: number): string => (words.length > most ? `${words.slice(0, most - 1)}…` : words)

/** What a check's params are, from the JSON schema of its input: each name, its type, and whether it may be left out. */
function paramsWords(input: RequirementCheckDef['input']): string {
  const schema = z.toJSONSchema(z.strictObject(input), { io: 'input', unrepresentable: 'any' }) as {
    properties?: Record<string, { type?: unknown; enum?: unknown[] }>
    required?: string[]
  }
  const params = Object.entries(schema.properties ?? {}).map(([name, { type, enum: values }]) => {
    const what = values ? `one of ${values.map((value) => JSON.stringify(value)).join(', ')}` : typeof type === 'string' ? type : 'a value'
    return `${name} (${what}${schema.required?.includes(name) ? '' : ', optional'})`
  })
  return params.join(', ') || 'none'
}

/** What the `project` tool says of the checks an item's requirement may name; nothing when there is none. */
export function checkLines(offered: OfferedCheck[]): string[] {
  if (!offered.length) return []
  const lines = offered.map((one) => {
    const { kind, name, description } = one.def
    const said = `- ${checkName(one)}, for a ${kind} of ${one.toolkit}: ${name}. ${description.replace(/\s+/g, ' ')} params: ${paramsWords(one.def.input)}.`
    return cut(said, CHECK_LINE_LIMIT)
  })
  return [`Checks a requirement of an item may have (the \`check\` of ${toolName('entry_add')}):`, ...lines]
}

const noSuchScope = (id: string): string => `There is no item or link ${JSON.stringify(id.slice(0, 60))}: scope is \`project\`, an item's id or a link's id.`
const noEntry = (id: string): string => `There is no entry ${JSON.stringify(id)}.`

/** The scope a tool names; null for what is not in the project. */
function scopeThere(id: string, { items, links }: Scopes): EntryScope | null {
  if (id === 'project') return { on: 'project' }
  if (items.has(id)) return { on: 'item', item: id }
  return links.has(id) ? { on: 'link', link: id } : null
}

/** Whether an entry is on what `id` names, which may have left the project. */
const isOn = ({ scope }: Entry, id: string): boolean => (scope.on === 'project' ? id === 'project' : (scope.on === 'item' ? scope.item : scope.link) === id)

function checkWords(check: EntryCheck): string {
  if (check.test === 'toolkit') return `${check.toolkit}_${check.check} ${cut(JSON.stringify(check.params), PARAMS_LIMIT)}`
  const { test, a, b, mm } = check
  if (test === 'lines-up') return `lines-up ${a} ${b} within ${mm} mm`
  if (test === 'fits-inside') return `fits-inside: ${a} inside ${b}, ${mm} mm to spare`
  return `clearance ${a} ${b}, at least ${mm} mm`
}

function questionWords({ options, multi, state, answer, why }: NonNullable<Entry['question']>): string {
  const among = `Options: ${options.map((option) => JSON.stringify(option)).join(', ')}${multi ? ' (any number of them)' : ''}.`
  if (state === 'open') return `${among} Open.`
  if (state === 'answered') return `${among} Answered: ${JSON.stringify(answer ?? '')}.`
  return `${among} Dropped${why === undefined ? '' : ` (${why})`}.`
}

/** The numbers of the prompts Claude's entries were written in, read only when one of them has a prompt. */
async function numbersFor(deps: BriefToolDeps, project: ProjectInfo, entries: Entry[]): Promise<(entry: Entry) => number | undefined> {
  const rows = entries.some((entry) => entry.by === 'agent' && entry.turn) ? await deps.prompts(project).catch(() => []) : []
  const numbers = new Map(rows.map((row) => [`${row.conversation} ${row.id}`, row.number]))
  return ({ turn }) => (turn ? numbers.get(`${turn.conversation} ${turn.prompt}`) : undefined)
}

/** The entries, each as one line. */
async function entryLines(deps: BriefToolDeps, project: ProjectInfo, entries: Entry[]): Promise<string[]> {
  const where = scopeId(deps.scopes(project))
  const numberOf = await numbersFor(deps, project, entries)
  return entries.map((entry) => {
    const { id, kind, scope, by, check, verdict, question, reference } = entry
    const number = numberOf(entry)
    const who = by === 'person' ? 'by the person' : `by you${number === undefined ? '' : `, prompt ${number}`}`
    return [
      `${id} ${kind} on ${scope.on === 'project' ? 'project' : where(scope)}, ${who}: ${JSON.stringify(entry.text)}`,
      check ? `Check: ${checkWords(check)}. ${verdict?.words ?? ''}` : '',
      question ? questionWords(question) : '',
      reference ? `File: ${APP.folder}/${reference.file}` : ''
    ]
      .filter(Boolean)
      .join(' ')
  })
}

/** The newest lines that fit in a tool's text, oldest first: how many older ones do not is said before them. */
function newestThatFit(lines: string[]): string[] {
  let from = lines.length - 1
  let length = lines[from].length
  while (from > 0 && length + 1 + lines[from - 1].length <= TOOL_TEXT_LIMIT - BESIDE_ROOM) length += 1 + lines[--from].length
  const kept = lines.slice(from)
  return from ? [`${from} older ones are left out: ask for one scope or kind.`, ...kept] : kept
}

const mm = z.number().min(0).optional()
const ref = z.string().max(MAX_REF)
const checkInput = z.union([
  z.strictObject({ test: z.enum(['lines-up', 'fits-inside', 'clearance']), a: ref, b: ref, mm }),
  z.strictObject({ check: z.string().max(100), params: z.record(z.string(), z.unknown()) })
])
type CheckInput = z.infer<typeof checkInput>

/** The check an entry on `scope` is to have, as the brief holds it, or why it can have none such. */
async function checkFor(deps: BriefToolDeps, project: ProjectInfo, scope: EntryScope, asked: CheckInput): Promise<{ check: EntryCheck } | { refusal: string }> {
  if ('test' in asked) {
    const { test, a, b } = asked
    if (test === 'clearance' && asked.mm === undefined) return { refusal: 'A clearance needs mm: the least distance asked for.' }
    const check: EntryCheck = { test, a, b, mm: asked.mm ?? (test === 'lines-up' ? DEFAULT_LINES_UP_MM : 0) }
    const wrong = linkCheckProblem(check, scope, deps.linkList(project))
    return wrong === null ? { check } : { refusal: wrong }
  }
  const offered = deps.checks(project, deps.sessionToolkits?.(project.id))
  const named = offered.find((one) => checkName(one) === asked.check)
  // On what is no item the brief says that a toolkit's check does not go there.
  if (scope.on !== 'item') {
    return named ? { check: { test: 'toolkit', toolkit: named.toolkit, check: named.def.id, params: asked.params } } : { refusal: `There is no check ${JSON.stringify(asked.check)}.` }
  }
  const kind = deps.itemKind(project, scope.item)
  const its = offered.filter((one) => one.toolkit === kind?.toolkit && one.def.kind === kind.kind)
  const found = its.find((one) => checkName(one) === asked.check)
  if (!found) {
    const there = its.length ? `For it: ${its.map(checkName).join(', ')}.` : 'It has none.'
    return { refusal: `There is no check ${JSON.stringify(asked.check)} for ${scope.item}. ${there}` }
  }
  // It takes no other param than its input names, as a tool takes no other argument.
  const read = await z.strictObject(found.def.input).safeParseAsync(structuredClone(asked.params))
  if (!read.success) {
    const [{ path, message }] = read.error.issues
    return { refusal: `The params of ${asked.check} do not fit: ${path.length ? `${path.join('.')}: ` : ''}${message}` }
  }
  // As asked, not as read: the check reads them again each time it runs.
  return { check: { test: 'toolkit', toolkit: found.toolkit, check: found.def.id, params: asked.params } }
}

const BRIEF_DESCRIPTION = `The project's brief: the person's words, requirements, decisions, questions and references, yours and theirs, one line each, with who wrote it, its check and verdict, and a question's answer. With no argument, all of them, the newest that fit. \`scope\` is \`project\`, an item's id or a link's id.`
const ENTRY_ADD_DESCRIPTION = `Writes an entry of yours in the brief, which the person sees where it applies. \`scope\` is \`project\`, an item's id or a link's id. A question needs ${MIN_OPTIONS} to ${MAX_OPTIONS} \`options\` of at most ${MAX_OPTION} characters each (\`multi\`: any number may be chosen) and waits for the person without holding your turn; start its text with the id of the item or link it is about and a colon, as in "box: Lid with screws or a snap fit?", and \`scope\` may then be left out. A requirement may have a \`check\`, which runs at once and again after each build: on a link, \`{ test, a, b, mm }\` with a ref of each of its two items (\`lines-up\`, within ${DEFAULT_LINES_UP_MM} mm unless \`mm\` says; \`fits-inside\`, a inside b with \`mm\` to spare, 0 unless said; \`clearance\`, at least \`mm\` apart, which it needs); on an item, \`{ check, params }\` with a check as ${toolName('project')} lists it.`
const ENTRY_EDIT_DESCRIPTION = `Changes the text or the check of an entry of yours. You never change the person's, nor one of yours they made theirs, nor the words of a question they answered. A changed check runs at once.`
const ENTRY_REMOVE_DESCRIPTION = "Removes an entry of yours. You never remove the person's, nor one of yours they made theirs."
const QUESTION_CLOSE_DESCRIPTION =
  'Closes an open question. With `answer`, the person answered it in their own words, which you record: only what they said. With none, you drop a question of yours that waits for no answer any more.'
const LINK_ADD_DESCRIPTION = 'Links two items of the project: what `a` does to `b`, read as "a <says> b", such as "sits in" (1 to 40 characters). The id is `<a>-<b>` unless one is given. Requirements on a link can be checked.'
const LINK_EDIT_DESCRIPTION = "Changes what a link says, and nothing else of it: between other items it is another link. It is refused for a link of the person's, which is one they made or whose words they changed: ask them."
const LINK_REMOVE_DESCRIPTION = "Removes a link, and your own entries on it with it. It is refused for a link of the person's, and while they have entries on it: ask them first."
const BRIEF_CHECK_DESCRIPTION = `Runs the checks of the brief's requirements now, all of them or the one of entry \`id\`, waits at most ${CHECK_WAIT_MS / 1000} s, and answers each verdict.`

export function registerBriefTools(registry: ToolRegistry, deps: BriefToolDeps): void {
  const me = (project: ProjectInfo): Who => {
    const turn = deps.turnNow(project.id)
    return { by: 'agent', ...(turn ? { turn } : {}) }
  }
  const find = (project: ProjectInfo, id: string): Entry | undefined => deps.brief.list(project.id).find((entry) => entry.id === id)

  /** An entry that was just written, and the verdict of its check, which is run for it. */
  const written = async (project: ProjectInfo, id: string, checked: boolean): Promise<Reply> => {
    const [ran] = checked ? await deps.checker.run(project, { entry: id, ms: ADD_CHECK_MS }) : []
    const entry = find(project, id)
    const line = entry ? (await entryLines(deps, project, [entry]))[0] : `${id} has been removed.`
    return text(ran ? `${line}\nChecked: ${ran.verdict.words}` : line)
  }

  const id = z.string().max(12)
  const scope = z.string().max(40)
  const words = z.string().max(MAX_ENTRY_TEXT)

  registry.add({
    owner: HOST,
    name: 'brief',
    alwaysLoad: true,
    description: BRIEF_DESCRIPTION,
    input: { scope: scope.optional(), kind: z.enum(Object.keys(KIND_WORDS) as [EntryKind, ...EntryKind[]]).optional(), open: z.boolean().optional(), id: id.optional() },
    run: async (input, project) => {
      const asked = input as { scope?: string; kind?: EntryKind; open?: boolean; id?: string }
      const { refusal, apart = NONE_KEPT } = deps.brief.state(project.id)
      if (refusal !== null) return refused(refusal)
      const all = deps.brief.list(project.id, { ...(asked.kind ? { kind: asked.kind } : {}), ...(asked.open === undefined ? {} : { open: asked.open }) })
      if (asked.id !== undefined && !find(project, asked.id)) return refused(noEntry(asked.id))
      const found = all.filter((entry) => (asked.id === undefined || entry.id === asked.id) && (asked.scope === undefined || isOn(entry, asked.scope)))
      // What has left the project still has its entries under its id.
      if (!found.length && asked.scope !== undefined && !scopeThere(asked.scope, deps.scopes(project))) return refused(noSuchScope(asked.scope))
      const hidden = keptWords(apart).join('\n')
      const filtered = Object.values(asked).some((value) => value !== undefined)
      const none = filtered ? 'No entries match.' : hidden ? '' : 'The brief has no entries.'
      const lines = found.length ? newestThatFit(await entryLines(deps, project, found)) : [none]
      return text([...lines, hidden].filter(Boolean).join('\n'))
    }
  })

  registry.add({
    owner: HOST,
    name: 'entry_add',
    description: ENTRY_ADD_DESCRIPTION,
    input: {
      kind: z.enum(AGENT_KINDS as [EntryKind, ...EntryKind[]]),
      scope: scope.optional(),
      text: words,
      options: z.array(z.string()).max(20).optional(),
      multi: z.boolean().optional(),
      check: checkInput.optional()
    },
    run: async (input, project) => {
      const asked = input as { kind: EntryKind; scope?: string; text: string; options?: string[]; multi?: boolean; check?: CheckInput }
      const scopes = deps.scopes(project)
      let on: EntryScope
      if (asked.scope !== undefined) {
        const there = scopeThere(asked.scope, scopes)
        if (!there) return refused(noSuchScope(asked.scope))
        on = there
      } else if (asked.kind === 'question') on = scopeOfQuestion(asked.text, undefined, scopes)
      else return refused(`A ${asked.kind} needs a scope: \`project\`, an item's id or a link's id.`)
      if (asked.check && asked.kind !== 'requirement') return refused('Only a requirement has a check.')
      const made = asked.check ? await checkFor(deps, project, on, asked.check) : null
      if (made && 'refusal' in made) return refused(made.refusal)
      const { kind, options, multi } = asked
      const entry = await deps.brief.add(
        project.id,
        { kind, scope: on, text: asked.text, ...(options ? { options } : {}), ...(multi === undefined ? {} : { multi }), ...(made ? { check: made.check } : {}) },
        me(project)
      )
      return written(project, entry.id, made !== null)
    }
  })

  registry.add({
    owner: HOST,
    name: 'entry_edit',
    description: ENTRY_EDIT_DESCRIPTION,
    input: { id, text: words.optional(), check: checkInput.optional() },
    run: async (input, project) => {
      const asked = input as { id: string; text?: string; check?: CheckInput }
      if (asked.text === undefined && !asked.check) return refused('Give the text, the check or both.')
      const entry = find(project, asked.id)
      if (!entry) return refused(noEntry(asked.id))
      const made = asked.check ? await checkFor(deps, project, entry.scope, asked.check) : null
      if (made && 'refusal' in made) return refused(made.refusal)
      await deps.brief.edit(project.id, asked.id, { ...(asked.text === undefined ? {} : { text: asked.text }), ...(made ? { check: made.check } : {}) }, me(project))
      return written(project, asked.id, made !== null)
    }
  })

  registry.add({
    owner: HOST,
    name: 'entry_remove',
    description: ENTRY_REMOVE_DESCRIPTION,
    input: { id },
    run: async (input, project) => {
      const asked = input as { id: string }
      await deps.brief.remove(project.id, asked.id, me(project))
      return text(`Removed ${asked.id}.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'question_close',
    description: QUESTION_CLOSE_DESCRIPTION,
    input: { id, answer: words.optional() },
    run: async (input, project) => {
      const asked = input as { id: string; answer?: string }
      if (asked.answer === undefined) {
        await deps.brief.drop(project.id, asked.id, me(project))
        return text(`${asked.id} is dropped: it waits for no answer.`)
      }
      // The agent has the answer: no prompt is to tell it.
      const got = deps.brief.answer(project.id, asked.id, asked.answer, 'agent', true)
      if ('refusal' in got) return refused(got.refusal)
      await got.written
      return text(`${asked.id} is answered: ${JSON.stringify(asked.answer)}.`)
    }
  })

  const says = z.string().max(200)
  const linked = ({ a, b, says: what }: { a: string; b: string; says: string }): string => `${a} ${what} ${b}`

  registry.add({
    owner: HOST,
    name: 'link_add',
    description: LINK_ADD_DESCRIPTION,
    input: { a: scope, b: scope, says, id: scope.optional() },
    run: async (input, project) => {
      const link = await deps.links.add(project, input as { a: string; b: string; says: string; id?: string }, me(project))
      return text(`Linked ${link.id}: ${linked(link)}.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'link_edit',
    description: LINK_EDIT_DESCRIPTION,
    input: { id: scope, says },
    run: async (input, project) => {
      const asked = input as { id: string; says: string }
      const link = await deps.links.edit(project, asked.id, asked.says, me(project))
      return text(`The link ${link.id} says: ${linked(link)}.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'link_remove',
    description: LINK_REMOVE_DESCRIPTION,
    input: { id: scope },
    run: async (input, project) => {
      const asked = input as { id: string }
      await deps.links.remove(project, asked.id, me(project))
      return text(`Removed the link ${asked.id}.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'brief_check',
    description: BRIEF_CHECK_DESCRIPTION,
    input: { id: id.optional() },
    run: async (input, project) => {
      const asked = input as { id?: string }
      if (asked.id !== undefined) {
        const entry = find(project, asked.id)
        if (!entry) return refused(noEntry(asked.id))
        if (!entry.check) return refused(`${asked.id} has no check.`)
      } else if (!deps.brief.list(project.id).some((entry) => entry.check)) return text('No requirement has a check.')
      const ran = await deps.checker.run(project, { ...(asked.id === undefined ? {} : { entry: asked.id }), ms: CHECK_WAIT_MS })
      const where = scopeId(deps.scopes(project))
      // The failing ones first, so that a cut of a long answer takes none of them before the others.
      const lines = [...ran]
        .sort((a, b) => Number(b.verdict.state === 'failing') - Number(a.verdict.state === 'failing'))
        .map(({ id: of, verdict }) => {
          const entry = find(project, of)
          return `${of}${entry ? ` on ${where(entry.scope)}` : ''}: ${verdict.words}`
        })
      return text(lines.join('\n') || 'No requirement has a check.')
    }
  })
}
