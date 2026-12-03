// "Waiting for you" in the Projects room: the open questions of every project, a column of slips, each saying which
// project it is of, with a button for each of its options.

import { type Entry, scopeWords } from '../../../shared/brief'
import { Button } from '../kit/Button'
import { Chip } from '../kit/Chip'
import { Answers } from './Answers'
import { idOfScope } from './scopes'

/** A question as the list of what waits shows it. */
export type WaitingEntry = Entry & {
  /** Where it is, in words (`scopeWords`). Without it, the id of what it is on. */
  scopeLabel?: string
  /** Which project it is of, and its folder, by which it is answered. */
  projectName?: string
  dir?: string
}

export interface WaitingProps<T extends WaitingEntry> {
  /** In the order they are shown. Those that are no open question are passed over. */
  entries: T[]
  /** Answered with what main made of it, or with a promise of that. */
  onAnswer: (entry: T, answer: string) => unknown
  /** "Open", on a slip. */
  onOpen?: (entry: T) => void
}

/** The id of the item or link, or that it is the whole project's. */
const where = (entry: WaitingEntry): string => entry.scopeLabel ?? (idOfScope(entry.scope) || scopeWords(entry.scope, [], new Set()))

export function WaitingSlip<T extends WaitingEntry>({ entry, onAnswer, onOpen }: { entry: T } & Omit<WaitingProps<T>, 'entries'>) {
  const { question, projectName } = entry
  return (
    <li className="waiting-slip" data-entry={entry.id}>
      <div className="waiting-where">
        <Chip>{projectName === undefined ? where(entry) : `${projectName} · ${where(entry)}`}</Chip>
      </div>
      <p className="waiting-text selectable">{entry.text}</p>
      <div className="waiting-answer">
        <Answers question={{ text: entry.text, options: question!.options, multi: question!.multi }} other={false} onAnswer={(answer) => onAnswer(entry, answer)} />
        {onOpen && (
          <Button variant="quiet" onClick={() => onOpen(entry)}>
            Open
          </Button>
        )}
      </div>
    </li>
  )
}

/** Nothing at all when nothing waits. */
export function Waiting<T extends WaitingEntry>({ entries, ...rest }: WaitingProps<T>) {
  const open = entries.filter((entry) => entry.question?.state === 'open')
  if (!open.length) return null
  return (
    <section className="waiting" aria-label="Waiting for you">
      <h3 className="waiting-name">
        <span>Waiting for you</span> <span className="waiting-count num">{open.length}</span>
      </h3>
      <ul className="waiting-list">
        {open.map((entry) => (
          // Ids are one project's, and this is a list over several.
          <WaitingSlip key={`${entry.dir ?? ''} ${entry.id}`} entry={entry} {...rest} />
        ))}
      </ul>
    </section>
  )
}
