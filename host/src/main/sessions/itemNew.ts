// How the tools of MOLDA's that write what is the person's, into their project (`item_new`, `item_remove`, `export`, `shelf_use`) or
// onto their shelf (`shelf_put`), follow the session's mode, which is the person's standing answer about writes. The
// session's settings have the CLI ask before each (`claude.ts`) and are fixed when it starts, while the mode changes as
// it runs: MOLDA answers that ask by the mode of the moment.
//
// One exception: a `shelf_put` that changes an entry already there (with `replaces`, or from a copy of it) and a
// `shelf_use` with `replace: true` destroy bytes MOLDA cannot give back, the shelf's old version (outside the project
// the person allowed edits in) or a copy's own changes, so the person is asked in every mode but Plan first, which
// refuses them. Only the shelf can say that a put is of a new entry (`ShelfCard`): where it cannot, the person is asked. The CLI sends MOLDA the ask of a tool in `permissions.ask` in
// every mode, `bypassPermissions` and `auto` too (its permission docs: "Actions no mode auto-approves"), and in
// `dontAsk` refuses the call itself.

import { APP_TITLE, toolName } from '../../shared/app'
import { SHELF_ENTRY_ID } from '../../shared/shelf'
import type { AskAnswer } from './transport'

/** The modes in which the person has allowed edits beforehand: the CLI would make a file edit there with no question. */
const EDITS_ALLOWED: ReadonlySet<string> = new Set(['acceptEdits', 'bypassPermissions', 'auto'])

export const PLAN_MAKES_NO_ITEM = 'No item was made: this chat is in the mode Plan first, which changes nothing. Make it once the person has approved the plan or chosen another mode.'

/** What `item_reference` says in Plan first, where it is refused as `item_new` is (it is not asked about, as `item_place` is not). */
export const PLAN_CHANGES_NOTHING =
  'Nothing was changed: this chat is in the mode Plan first, which changes nothing. Change it once the person has approved the plan or chosen another mode.'

const DENIED = 'The person denied this: no item was made, and nothing in the project changed.'

const withReason = (words: string) => (reason: string): string => (reason === '' ? words : `${words} They said: ${reason}`)

/** What the agent is told when the person denies the item on its card, with their reason when they gave one. */
export const deniedItem = withReason(DENIED)

export const PLAN_REMOVES_NO_ITEM = 'No item was removed: this chat is in the mode Plan first, which changes nothing. Remove it once the person has approved the plan or chosen another mode.'

export const PLAN_EXPORTS_NOTHING =
  'Nothing was exported or changed: this chat is in the mode Plan first, which changes nothing. Export once the person has approved the plan or chosen another mode.'

export const PLAN_PUTS_NOTHING =
  'Nothing was put on the shelf: this chat is in the mode Plan first, which changes nothing. Put it once the person has approved the plan or chosen another mode.'

export const PLAN_USES_NOTHING =
  'Nothing was copied from the shelf: this chat is in the mode Plan first, which changes nothing. Copy it once the person has approved the plan or chosen another mode.'

/** The arguments of a call, which no one has checked yet: the CLI asks before the tool reads them. */
const argumentsOf = (input: unknown): Record<string, unknown> => (typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {})

/** An entry's id as a card says it; whatever is no id is not repeated in MOLDA's own words. */
const entryNamed = (id: unknown): string => (typeof id === 'string' && SHELF_ENTRY_ID.test(id) ? id : 'an entry')

/** How the card of a call that destroys something ends. */
export const everyMode = (given: string): string => `${APP_TITLE} cannot give ${given} back, so it asks in every mode.`

/** What the shelf says of a call of one of its tools, from what it holds as the ask comes (`shelf/store.ts`, `card`). */
export interface ShelfCard {
  /** What the card says a yes does. */
  words: string
  /** A put of an id the shelf does not hold: it changes nothing that is there. */
  newEntry?: true
}

// What the cards of calls that destroy something say by the call alone, for where the shelf cannot word them.
function changedByPut(input: unknown, card?: ShelfCard): string | undefined {
  const { id, replaces } = argumentsOf(input)
  if (replaces === undefined) {
    return card?.newEntry ? undefined : `Puts this folder over whatever the shelf holds as ${entryNamed(id)}. ${everyMode('that')}`
  }
  const version = Number.isSafeInteger(replaces) ? `v${replaces as number}` : undefined
  return `Replaces ${entryNamed(id)}${version ? ` ${version}` : ''} on the shelf with this folder. ${everyMode(version ?? 'that version')}`
}

function lostByUse(input: unknown): string | undefined {
  const { entry, replace } = argumentsOf(input)
  // Anything but a plain no: what the tool would refuse is no reason to ask less.
  if (replace === undefined || replace === false) return undefined
  return `Copies ${entryNamed(entry)} into the item even over a copy that has changes of its own. ${everyMode('them')}`
}

interface Asked {
  plan: string
  denied(reason: string): string
  /** For a call that destroys what cannot be given back: what its card says. The person is asked about it whatever the mode. */
  destroys?(input: unknown, card?: ShelfCard): string | undefined
}

/** What the tools that are asked about say when the mode, or the person, says no. */
export const ASKED: Readonly<Record<string, Asked>> = {
  [toolName('item_new')]: { plan: PLAN_MAKES_NO_ITEM, denied: deniedItem },
  [toolName('item_remove')]: { plan: PLAN_REMOVES_NO_ITEM, denied: withReason('The person denied this: the item was not removed, and nothing in the project changed.') },
  [toolName('export')]: { plan: PLAN_EXPORTS_NOTHING, denied: withReason('The person denied this: nothing was exported or changed.') },
  [toolName('shelf_put')]: { plan: PLAN_PUTS_NOTHING, denied: withReason('The person denied this: nothing was put on the shelf.'), destroys: changedByPut },
  [toolName('shelf_use')]: { plan: PLAN_USES_NOTHING, denied: withReason('The person denied this: nothing was copied from the shelf, and nothing in the project changed.'), destroys: lostByUse }
}

/**
 * The answer a mode gives by itself to the ask before one of these tools, whose words in plan mode are `plan`;
 * undefined where the person is to be asked. With `destroys`, no mode says yes for them.
 */
export function itemNewByMode(mode: string | undefined, input: unknown, plan: string = PLAN_MAKES_NO_ITEM, destroys = false): AskAnswer | undefined {
  if (mode === 'plan') return { behavior: 'deny', message: plan }
  return !destroys && mode !== undefined && EDITS_ALLOWED.has(mode) ? { behavior: 'allow', updatedInput: input } : undefined
}
