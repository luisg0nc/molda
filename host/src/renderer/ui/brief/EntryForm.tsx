// A new entry of the person's: what kind it is, what it says, what it is about, and on a link's requirement how it is
// checked. A reference is no words but files, given here or dropped. Main holds what an entry may be and says so when it
// refuses one, and what was typed stays until it is taken. `AddEntry` is the button that opens the form in its place.

import type { EntryCheck, EntryScope } from '@molda/sdk'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { KIND_WORDS, MAX_ENTRY_TEXT, PERSON_KINDS } from '../../../shared/brief'
import type { Bridge } from '../../../shared/bridge'
import { hint, pressed } from '../../../shared/keys'
import { DEFAULT_LINES_UP_MM } from '../../../shared/linkChecks'
import type { LinkState } from '../../../shared/links'
import { useAct } from './act'
import { confirmReferences } from './confirmReferences'
import { type MoveTarget, sameScope } from './scopes'

export type NewEntryOfPerson = Parameters<Bridge['brief']['add']>[1]
type Kind = NewEntryOfPerson['kind'] | 'reference'
type Test = Exclude<EntryCheck['test'], 'toolkit'>
/** A link as the form needs it, to check a requirement on it. */
export type CheckedLink = Pick<LinkState, 'id' | 'a' | 'b'>

const WRITTEN = PERSON_KINDS.filter((kind): kind is NewEntryOfPerson['kind'] => kind !== 'reference')

/** What each kind is, and who acts on it, under its word. */
export const KIND_LINES: Record<Kind, string> = {
  words: 'What you want, said your way. Claude is told with your next prompt.',
  requirement: 'A rule the work has to meet. One with a check is checked, and Claude is told when it fails.',
  decision: 'Something settled. Claude is told of it and cannot change it.',
  reference: 'Photos, PDFs or STEP files for Claude to read. A copy is kept with the project.'
}

const TESTS: ReadonlyArray<{ id: Test; name: string }> = [
  { id: 'lines-up', name: 'Lines up' },
  { id: 'fits-inside', name: 'a fits inside b' },
  { id: 'clearance', name: 'Clearance' }
]
/** The distance a test takes when none is typed. A clearance takes none: it has to be said. */
const DEFAULT_MM: Record<Test, number | null> = { 'lines-up': DEFAULT_LINES_UP_MM, 'fits-inside': 0, clearance: null }
const FILES = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.step,.stp'

/** The check the fields of a form say; nothing for none, and a problem in words for what is no check. */
export function checkOf(test: Test | '', a: string, b: string, mm: string): { check?: EntryCheck; problem?: string } {
  if (test === '') return {}
  if (!a.trim() || !b.trim()) return { problem: 'A check names two refs.' }
  const typed = mm.trim()
  // A comma is how many people write a decimal.
  const distance = typed === '' ? DEFAULT_MM[test] : Number(typed.replace(',', '.'))
  if (distance === null) return { problem: 'A clearance needs its distance in mm.' }
  if (!Number.isFinite(distance) || distance < 0) return { problem: 'mm is a number of 0 or more.' }
  return { check: { test, a: a.trim(), b: b.trim(), mm: distance } }
}

export interface EntryFormProps {
  /** What it is about, as it opens. */
  scope: EntryScope
  /** What else it can be about. With one or none, there is nothing to choose. */
  about?: MoveTarget[]
  /** The project's links, whose requirements may carry a check. */
  links?: ReadonlyArray<CheckedLink>
  onAdd: (entry: NewEntryOfPerson) => unknown
  /** Files as references. With it, a reference is one of the kinds. */
  onFiles?: (scope: EntryScope, files: File[]) => unknown
  /** With it the form can be left, and is when its entry was taken. */
  onClose?: () => void
  /** The kind chosen as it opens, where what is wanted is known: the focus is then in its text, not on the kinds. */
  startAt?: NewEntryOfPerson['kind']
}

export function EntryForm({ scope: given, about = [], links = [], onAdd, onFiles, onClose, startAt }: EntryFormProps) {
  const act = useAct()
  const ids = useId()
  const kinds: Kind[] = onFiles ? [...WRITTEN, 'reference'] : [...WRITTEN]
  const [kind, setKind] = useState<Kind>(startAt ?? 'requirement')
  const [chosen, setScope] = useState(given)
  // Where the scope the form was opened at is the only one, it is that one however it was handed.
  const scope = about.length > 1 ? chosen : given
  const link = scope.on === 'link' ? links.find((one) => one.id === scope.link) : undefined
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [test, setTest] = useState<Test | ''>('')
  const [a, setA] = useState(link?.a ?? '')
  const [b, setB] = useState(link?.b ?? '')
  const [mm, setMm] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const checkable = kind === 'requirement' && link !== undefined
  const empty = kind === 'reference' ? files.length === 0 : text.trim() === ''
  const done = (): void => {
    if (onClose) return onClose()
    setText('')
    setMm('')
  }
  const add = (): void => {
    if (empty) return
    if (kind === 'reference') {
      setWrong(null)
      if (confirmReferences(files)) act.run(() => onFiles!(scope, files), done)
      return
    }
    const made = checkable ? checkOf(test, a, b, mm) : {}
    setWrong(made.problem ?? null)
    if (made.problem !== undefined) return
    act.run(() => onAdd({ kind, scope, text: text.trim(), ...(made.check ? { check: made.check } : {}) }), done)
  }
  const keyed = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    if (pressed(e, 'form.add')) {
      e.preventDefault()
      if (!act.busy) add()
    } else if (onClose && pressed(e, 'form.close')) {
      // What the form is in, a drawer or a page, hears nothing of it.
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  const problem = wrong ?? act.problem
  const choose = (value: string): void => {
    const target = about[Number(value)]
    if (!target) return
    setScope(target.scope)
    const next = target.scope.on === 'link' ? links.find((one) => one.id === (target.scope as { link: string }).link) : undefined
    setTest('')
    setA(next?.a ?? '')
    setB(next?.b ?? '')
    setWrong(null)
  }
  return (
    <form
      className="entry-form"
      onKeyDown={keyed}
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <fieldset className="entry-kinds">
        <legend>What are you adding?</legend>
        {kinds.map((one) => (
          <label key={one} className="entry-kind-option">
            <input type="radio" name={`${ids}-kind`} value={one} checked={kind === one} autoFocus={onClose !== undefined && startAt === undefined && one === 'requirement'} aria-labelledby={`${ids}-${one}`} aria-describedby={`${ids}-${one}-line`} onChange={() => setKind(one)} />
            <b id={`${ids}-${one}`}>{KIND_WORDS[one]}</b>
            <span id={`${ids}-${one}-line`}>{KIND_LINES[one]}</span>
          </label>
        ))}
      </fieldset>
      {kind === 'reference' ? (
        <label className="molda-field-label">
          <span>Files</span>
          <input type="file" className="entry-files" multiple accept={FILES} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </label>
      ) : (
        <label className="molda-field-label">
          <span>The entry’s text</span>
          <textarea className="molda-field" aria-label="The entry’s text" autoFocus={startAt !== undefined} rows={3} maxLength={MAX_ENTRY_TEXT} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {about.length > 1 && (
        <label className="molda-field-label">
          <span>What it is about</span>
          <select className="molda-field" value={about.findIndex((one) => sameScope(one.scope, scope))} onChange={(e) => choose(e.target.value)}>
            {about.map((one, n) => (
              <option key={n} value={n}>
                {one.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {checkable && (
        <div className="entry-check">
          <label className="molda-field-label">
            <span>How is it checked?</span>
            <select className="molda-field" value={test} onChange={(e) => setTest(e.target.value as Test | '')}>
              <option value="">Not checked by the app</option>
              {TESTS.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          {test !== '' && (
            <>
              <label className="molda-field-label">
                <span>a</span>
                <input className="molda-field num" aria-label="Ref of a" value={a} onChange={(e) => setA(e.target.value)} />
              </label>
              <label className="molda-field-label">
                <span>b</span>
                <input className="molda-field num" aria-label="Ref of b" value={b} onChange={(e) => setB(e.target.value)} />
              </label>
              <label className="molda-field-label">
                <span>mm</span>
                <input className="molda-field num" aria-label="Distance in mm" inputMode="decimal" placeholder={DEFAULT_MM[test] === null ? '' : String(DEFAULT_MM[test])} value={mm} onChange={(e) => setMm(e.target.value)} />
              </label>
            </>
          )}
        </div>
      )}
      <div className="entry-form-acts">
        {onClose && (
          <button type="button" className="molda-button molda-button-quiet" title={hint('form.close')} onClick={onClose}>
            Cancel
          </button>
        )}
        <button type="submit" className="molda-button molda-button-ink entry-form-add" title={hint('form.add')} disabled={act.busy || empty}>
          {kind === 'words' ? 'Add your words' : `Add ${kind}`}
        </button>
      </div>
      {problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}

/** What the button that opens the form says, wherever it is. */
export const ADD_WORDS = 'Add a requirement, your words or a reference'

/**
 * The button that opens the form in its place, and takes the focus back as the form goes. With `startAt` the form stands
 * open from the first, at that kind; opened again after, it opens as any does.
 */
export function AddEntry({ startAt, ...props }: Omit<EntryFormProps, 'onClose'>) {
  const [first, setFirst] = useState(startAt)
  const [open, setOpen] = useState(startAt !== undefined)
  const button = useRef<HTMLButtonElement>(null)
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !open) button.current?.focus({ preventScroll: true })
    was.current = open
  }, [open])
  const close = (): void => {
    setFirst(undefined)
    setOpen(false)
  }
  if (open) return <EntryForm {...props} startAt={first} onClose={close} />
  return (
    <button ref={button} type="button" className="entry-add" aria-expanded="false" onClick={() => setOpen(true)}>
      <span className="entry-add-plus" aria-hidden="true">
        +
      </span>
      {ADD_WORDS}
    </button>
  )
}
