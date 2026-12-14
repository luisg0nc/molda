// "Rename" of a project, in the Projects room and at the project's head: a button, and a card with the name to write.
// It changes what the project is called (`molda.json`), never its folder.

import { useEffect, useRef, useState } from 'react'
import type { RenameResult } from '../../shared/bridge'
import { displayNameProblem, MAX_PROJECT_NAME } from '../../shared/projectName'
import { shownWords } from '../state/home'
import { Button } from './kit/Button'
import { Popover } from './Popover'
import { reason } from './reason'

export interface RenameFormProps {
  /** What the project is called now. */
  name: string
  rename: (name: string) => Promise<RenameResult>
  /** The new name is taken, or the person gave up. */
  onDone: () => void
}

/** The name being written, and what sending it does: the rules of "Rename", wherever it is asked. */
export function useRenaming(name: string, rename: RenameFormProps['rename'], onDone: () => void) {
  const [written, setWritten] = useState(name)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = (): void => {
    const next = written.trim()
    if (next === name) return onDone()
    const wrong = displayNameProblem(next)
    if (wrong !== null) return setProblem(wrong)
    setBusy(true)
    setProblem(null)
    rename(next).then(
      (result) => {
        setBusy(false)
        if (result.ok) onDone()
        else setProblem(shownWords(result.problem))
      },
      (e: unknown) => {
        setBusy(false)
        setProblem(reason(e))
      }
    )
  }
  return { written, setWritten, problem, busy, send }
}

export function RenameForm({ name, rename, onDone }: RenameFormProps) {
  const { written, setWritten, problem, busy, send } = useRenaming(name, rename, onDone)
  const field = useRef<HTMLInputElement>(null)
  // Not `autoFocus`: that runs while the popover is still hidden, to be placed, where nothing takes the focus.
  useEffect(() => field.current?.focus(), [])
  return (
    <form
      className="rename-form"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      <label className="rename-label">
        Name of the project
        <input ref={field} className="molda-field" maxLength={MAX_PROJECT_NAME} value={written} onChange={(e) => setWritten(e.target.value)} />
      </label>
      <p className="rename-note">The folder keeps its name.</p>
      {problem !== null && (
        <p className="rename-problem selectable" role="alert">
          {problem}
        </p>
      )}
      <div className="rename-actions">
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="ink" type="submit" disabled={busy}>
          Rename
        </Button>
      </div>
    </form>
  )
}

export function RenameProject({ name, rename, className }: { name: string; rename: RenameFormProps['rename']; className?: string }) {
  const [shown, setShown] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`molda-button molda-button-quiet${className ? ` ${className}` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={`Rename ${name}`}
        onClick={() => setShown(!shown)}
      >
        Rename
      </button>
      {shown && (
        <Popover anchor={button.current} width={290} aria-label={`Rename ${name}`} onClose={() => setShown(false)}>
          <RenameForm name={name} rename={rename} onDone={() => setShown(false)} />
        </Popover>
      )}
    </>
  )
}
