// One entry of the brief, wherever it is shown: a card whose spine says how it stands (a check's verdict, or a question
// that waits), its kind by its mark and its word, where it is when that is not where it is shown, its words, what came
// of it, who wrote it, and what the person may do with it. The card is a stop of the keys, and with the focus in it the
// keys of `keys.ts` (scope `entry`) edit it, remove it and make it the person's. Main holds the rules of who may change
// what. The card offers only what they allow, and says main's own words when it is refused anyway.

import type { EntryScope } from '@molda/sdk'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { type Entry, KIND_WORDS, MAX_ENTRY_TEXT, NOT_CHECKED, sizeWords } from '../../../shared/brief'
import { hint, pressed } from '../../../shared/keys'
import { isTextField } from '../../state/nav'
import { Brought } from '../Brought'
import { Confirm } from '../Confirm'
import { Chip } from '../kit/Chip'
import { useAct } from './act'
import { Answers } from './Answers'
import { type EntryTone, toneOf } from './briefList'
import { KindIcon } from './KindIcon'
import { type MoveTarget, sameScope } from './scopes'

/** What the person may ask of an entry. What is left out is not offered. Each may answer with a promise, which is waited for. */
export interface EntryActions {
  onAnswer?: (answer: string) => unknown
  /** "Make it yours". */
  onAdopt?: () => unknown
  /** The new words. */
  onEdit?: (text: string) => unknown
  onRemove?: () => unknown
  /** A question to another of `moveTo`, without taking it over. */
  onMove?: (scope: EntryScope) => unknown
  /** Where a question can be moved to: the project, its items and its links. With none, "Move to" is not offered. */
  moveTo?: MoveTarget[]
}

export interface EntryCardProps extends EntryActions {
  entry: Entry
  /** The chip of where it is (`scopeWords`), for a list that does not say it: a link's name, or "box (gone)". */
  scopeLabel?: string
  /** The number of the prompt Claude wrote it in, when it is known. */
  promptNumber?: number
  /** For tests: the time that "when" is said from. */
  now?: number
}

/** What the lamp at the head of a card says of its check. */
const LAMPS: Partial<Record<EntryTone, string>> = { pass: 'Passing', fail: 'Failing', none: 'Not checked' }

/** The test a check of two refs makes, in words. A toolkit's check says what it is by its verdict alone. */
function testWords({ check }: Entry): string | null {
  if (!check || check.test === 'toolkit') return null
  if (check.test === 'clearance') return `Clearance of ${check.mm} mm`
  return check.test === 'lines-up' ? 'Lines up' : 'Fits inside'
}

/** The day a time falls on, as this computer has it. */
const day = (at: Date): string => `${at.getFullYear()} ${at.getMonth()} ${at.getDate()}`

/**
 * When an entry was written: today its time, then "Yesterday", then the date. A question says it was asked then, and a
 * decision that it was agreed. Empty for a time that is no time.
 */
export function whenWords({ madeAt, kind }: Pick<Entry, 'madeAt' | 'kind'>, now: number, locale?: string): string {
  const then = new Date(madeAt)
  if (!Number.isFinite(then.getTime())) return ''
  const today = new Date(now)
  const before = new Date(now)
  before.setDate(before.getDate() - 1)
  const isToday = day(then) === day(today)
  const yesterday = day(then) === day(before)
  const said = isToday
    ? then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : yesterday
      ? 'Yesterday'
      : then.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
  if (kind !== 'question' && kind !== 'decision') return said
  const verb = kind === 'question' ? 'Asked' : 'Agreed'
  if (isToday) return kind === 'question' ? `${verb} at ${said}` : `${verb} ${said}`
  return yesterday ? `${verb} yesterday` : `${verb} on ${said}`
}

export function whoWords({ by, from }: Pick<Entry, 'by' | 'from'>, promptNumber: number | undefined): string {
  if (by === 'person') return from ? 'Yours, from Claude' : 'You'
  return promptNumber === undefined ? 'Claude' : `Claude, prompt ${promptNumber}`
}

/** What became of a question that no longer waits. */
function outcome(question: NonNullable<Entry['question']>): { lead: string; answer?: string } | null {
  if (question.state === 'dropped') return { lead: question.why ?? 'Dropped' }
  if (question.state !== 'answered') return null
  // One Claude recorded was said in the chat too.
  const where = question.where === undefined ? '' : question.where === 'list' ? ' in the list' : ' in the chat'
  return { lead: `Answered${where}: `, answer: question.answer ?? '' }
}

function Lamp({ entry, tone }: { entry: Entry; tone: EntryTone }) {
  if (tone === 'open') return <span className="entry-wait">Waiting for you</span>
  const { question } = entry
  const said = question ? (question.state === 'answered' ? 'Answered' : 'Dropped') : LAMPS[tone]
  if (said === undefined) return null
  return (
    <span className="entry-state" data-tone={question ? (question.state === 'answered' ? 'pass' : 'none') : tone}>
      {said}
    </span>
  )
}

export function EntryCard({ entry, scopeLabel, promptNumber, now = Date.now(), moveTo = [], onAnswer, onAdopt, onEdit, onRemove, onMove }: EntryCardProps) {
  const { id, kind, text, by, check, question, reference } = entry
  const act = useAct()
  /** The new words while they are being written. */
  const [draft, setDraft] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const card = useRef<HTMLElement>(null)
  const wrote = useRef(false)
  const open = question?.state === 'open'
  const done = question ? outcome(question) : null
  const tone = toneOf(entry)
  const verdict = check ? (entry.verdict ?? NOT_CHECKED) : null
  const targets = onMove && question ? moveTo : []
  // A question is Claude's and stays so (`mayChange`).
  const adopt = by === 'agent' && !question ? onAdopt : undefined
  const edit = by === 'person' ? onEdit : undefined
  const when = whenWords(entry, now)
  const save = (): void => {
    const words = draft?.trim()
    if (words) act.run(() => onEdit!(words), () => setDraft(null))
  }
  // The field goes as the words are kept or left: the focus is the card's again, where it was nowhere else.
  useEffect(() => {
    if (draft !== null) wrote.current = true
    else if (wrote.current) {
      wrote.current = false
      if (document.activeElement === null || document.activeElement === document.body) card.current?.focus({ preventScroll: true })
    }
  }, [draft])
  const keyed = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.repeat || draft !== null || removing) return
    if (isTextField(e.target) || (e.target as { tagName?: string }).tagName === 'SELECT') return
    const does = pressed(e, 'entry.edit')
      ? edit && (() => setDraft(text))
      : pressed(e, 'entry.remove')
        ? onRemove && (() => setRemoving(true))
        : pressed(e, 'entry.adopt')
          ? adopt && (() => act.run(adopt))
          : undefined
    if (!does) return
    e.preventDefault()
    does()
  }
  return (
    <article ref={card} className="entry" tabIndex={0} aria-label={`${KIND_WORDS[kind]} ${id}`} data-entry={id} data-kind={kind} data-state={tone} onKeyDown={keyed}>
      <div className="entry-top">
        <span className="entry-kind">
          <KindIcon kind={kind} size={16} />
          <span>{KIND_WORDS[kind]}</span>
        </span>
        {scopeLabel !== undefined && (
          <Chip className="entry-scope" title={scopeLabel}>
            {scopeLabel}
          </Chip>
        )}
        <Lamp entry={entry} tone={tone} />
      </div>
      {draft === null ? (
        <p className="entry-text selectable">{text}</p>
      ) : (
        <form
          className="entry-edit"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <textarea
            className="molda-field"
            aria-label={`New words of ${id}`}
            rows={3}
            maxLength={MAX_ENTRY_TEXT}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !pressed(e, 'field.leave')) return
              e.preventDefault()
              setDraft(null)
            }}
          />
          <div className="entry-edit-acts">
            <button type="button" className="molda-button molda-button-quiet" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="submit" className="molda-button molda-button-ink" disabled={act.busy || draft.trim() === ''}>
              Save
            </button>
          </div>
        </form>
      )}
      {verdict && (
        <p className="entry-verdict selectable" data-tone={tone}>
          {testWords(entry) !== null && <b className="entry-test">{testWords(entry)}</b>}{' '}
          <span className="entry-verdict-words">{verdict.words}</span>
          {verdict.last && <span className="entry-verdict-last">{`Last: ${verdict.last.words}`}</span>}
        </p>
      )}
      {reference && (
        <p className="entry-file">
          <KindIcon kind="reference" size={14} />
          <span className="entry-file-name" title={reference.name}>
            {reference.name}
          </span>
          <span className="entry-file-size num">{sizeWords(reference.bytes)}</span>
        </p>
      )}
      {question && open && onAnswer && <Answers question={{ text, options: question.options, multi: question.multi }} other="behind" onAnswer={onAnswer} />}
      {done && (
        <p className="entry-outcome selectable">
          {done.lead}
          {done.answer !== undefined && <b>{done.answer}</b>}
        </p>
      )}
      <div className="entry-foot">
        <span className="entry-who">
          {whoWords(entry, promptNumber)}
          {entry.adopted !== undefined && (
            <>
              , <Brought toolkit={entry.adopted} />
            </>
          )}
        </span>
        {when !== '' && <span className="entry-when">{when}</span>}
        {draft === null && (adopt || edit || onRemove || targets.length > 0) && (
          <div className="entry-acts">
            {adopt && (
              <button type="button" className="molda-button molda-button-quiet" title={hint('entry.adopt')} disabled={act.busy} onClick={() => act.run(adopt)}>
                Make it yours
              </button>
            )}
            {edit && (
              <button type="button" className="molda-button molda-button-quiet" title={hint('entry.edit')} disabled={act.busy} onClick={() => setDraft(text)}>
                Edit
              </button>
            )}
            {targets.length > 0 && (
              <select
                className="molda-field entry-move"
                aria-label={`Move ${id} to`}
                disabled={act.busy}
                value=""
                onChange={(e) => {
                  const target = targets[Number(e.target.value)]
                  if (target) act.run(() => onMove!(target.scope))
                }}
              >
                <option value="" disabled>
                  Move to
                </option>
                {targets.map((target, n) => (sameScope(target.scope, entry.scope) ? null : (
                  <option key={n} value={n}>
                    {target.label}
                  </option>
                )))}
              </select>
            )}
            {onRemove && (
              <button type="button" className="molda-button molda-button-quiet" title={hint('entry.remove')} disabled={act.busy} onClick={() => setRemoving(true)}>
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      {act.problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {act.problem}
        </p>
      )}
      {removing && onRemove && (
        <Confirm
          label="Remove this entry?"
          accept="Remove"
          cancel="Keep it"
          onCancel={() => setRemoving(false)}
          onAccept={() => {
            setRemoving(false)
            act.run(onRemove)
          }}
        >
          {reference ? `${id} and its file are deleted. This cannot be undone.` : `${id} is deleted. This cannot be undone.`}
        </Confirm>
      )}
    </article>
  )
}
