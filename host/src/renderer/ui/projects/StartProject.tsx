// "What are you making?": the one way a project starts. The words, which toolkits it has on, the files that are its
// first references, and then where its folder goes and what it is called.

import { useState } from 'react'
import { MAX_ENTRY_TEXT } from '../../../shared/brief'
import { pressed } from '../../../shared/keys'
import { mayStartOn, startsOn } from '../../../shared/newProject'
import { MAX_PROJECT_NAME, projectNameProblem, proposedName } from '../../../shared/projectName'
import type { ToolkitState } from '../../../shared/toolkits'
import { shownAt } from '../../state/home'
import { StartChoice } from '../chat/StartChoice'
import { Button } from '../kit/Button'
import { Field } from '../kit/Field'
import { ToolkitLogo } from '../ToolkitLogo'
import { DropZone } from './DropZone'

/** A new project as the form has it: its files are still the window's. */
export interface NewProjectDraft {
  parent: string
  name: string
  words: string
  toolkits: string[]
  files: File[]
}

export interface StartProjectProps {
  /** The toolkits there are; null while main has not listed them. */
  toolkits: ToolkitState[] | null
  busy: boolean
  /** Asks where the folder goes; null when the person chooses nowhere. */
  onPickParent: () => Promise<string | null>
  onStart: (draft: NewProjectDraft) => void
  /** The way back to the projects; absent where there is none to go back to. */
  onBack?: () => void
}

/** The name of a new project, asked once the person has said where it goes, with one proposed. */
export function NewName({ parent, proposed, busy, onCreate, onLeave }: { parent: string; proposed: string; busy: boolean; onCreate: (name: string) => void; onLeave: () => void }) {
  const [name, setName] = useState(proposed)
  // What is in the folder is main's to look at: it refuses a name that is taken, in words.
  const problem = name === '' ? null : projectNameProblem(name, [])
  const ready = name !== '' && problem === null && !busy
  return (
    <form
      className="new-project"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onCreate(name)
      }}
      onKeyDown={(e) => {
        if (!pressed(e, 'field.leave')) return
        e.preventDefault()
        onLeave()
      }}
    >
      <p className="new-project-where">
        A new folder in <span className="num selectable">{shownAt(parent)}</span>
      </p>
      <Field type="text" className="new-project-name" aria-label="Name of the new project" placeholder="Name" maxLength={MAX_PROJECT_NAME} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" variant="accent" disabled={!ready}>
        Create
      </Button>
      <Button variant="quiet" onClick={onLeave}>
        Cancel
      </Button>
      {problem !== null && <p className="new-project-problem">{problem}</p>}
    </form>
  )
}

/** Shapes in dashed lines about the question, only to be seen. */
const OUTLINES: ReadonlyArray<[string, string]> = [
  ['start-outline-a', 'M100 30 170 62v56l-70 32-70-32V62zM30 62l70 32 70-32M100 94v56'],
  ['start-outline-b', 'M30 20h140a10 10 0 0 1 10 10v90a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10V30a10 10 0 0 1 10-10zM54 52h32v32H54zM146 68a18 18 0 1 1-36 0 18 18 0 0 1 36 0'],
  ['start-outline-c', 'M78 30v74q0 36 32 36 30 0 30-28V98'],
  ['start-outline-d', 'M30 120V60q0-24 26-24h114M150 22h34v28h-34z']
]

export function StartProject({ toolkits, busy, onPickParent, onStart, onBack }: StartProjectProps) {
  const [words, setWords] = useState('')
  /** What the person switched, by id: the rest go by how each toolkit stands. */
  const [switched, setSwitched] = useState<Record<string, boolean>>({})
  const [files, setFiles] = useState<File[]>([])
  const [parent, setParent] = useState<string | null>(null)
  const loaded = (toolkits ?? []).filter((toolkit) => toolkit.status === 'loaded')
  const isOn = (toolkit: ToolkitState): boolean => switched[toolkit.id] ?? startsOn(toolkit)
  // A start made now would leave out one that is about to be ready.
  const checking =
    toolkits === null || loaded.some((one) => switched[one.id] === undefined && mayStartOn(one) && (one.readiness.state === 'unknown' || one.readiness.state === 'checking'))
  const ready = words.trim() !== '' && !busy && !checking
  const start = (): void => {
    if (ready) void onPickParent().then((chosen) => chosen !== null && setParent(chosen))
  }
  return (
    <div className="start">
      {OUTLINES.map(([name, path]) => (
        <svg key={name} className={`start-outline ${name}`} viewBox="0 0 200 170" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="7 7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={path} />
        </svg>
      ))}
      <div className="start-form">
        {onBack && (
          <Button variant="quiet" className="start-back" disabled={busy} onClick={onBack}>
            Back to your projects
          </Button>
        )}
        <h1 id="start-question">What are you making?</h1>
        <form
          className="start-ask"
          onSubmit={(e) => {
            e.preventDefault()
            start()
          }}
        >
          <textarea
            className="molda-field start-words"
            aria-labelledby="start-question"
            placeholder="What is it, what does it have to do or fit, and what do you have already, such as sizes or parts?"
            maxLength={MAX_ENTRY_TEXT}
            // Three lines to start; the sheet grows it with its text.
            rows={3}
            // After "New project" only. A room with no project is also come to by the arrows, which keep the focus.
            autoFocus={onBack !== undefined}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            onKeyDown={(e) => {
              // A new line (`start.newline`) is the box's own, as is the Enter that ends a composed character.
              if (e.nativeEvent.isComposing || !pressed(e, 'start.send') || pressed(e, 'start.newline')) return
              e.preventDefault()
              start()
            }}
          />
          <Button type="submit" variant="accent" className="start-go" disabled={!ready}>
            Start
          </Button>
        </form>
        {parent !== null && (
          <NewName
            key={parent}
            parent={parent}
            proposed={proposedName(words)}
            busy={busy || !ready}
            onLeave={() => setParent(null)}
            onCreate={(name) => onStart({ parent, name, words: words.trim(), toolkits: loaded.filter(isOn).map((one) => one.id), files })}
          />
        )}
        {checking && (
          <p className="start-checking" role="status">
            Checking the toolkits…
          </p>
        )}
        {loaded.length > 0 && (
          <div className="start-kits" role="group" aria-label="Toolkits">
            <span className="start-kits-name">Toolkits</span>
            {loaded.map((toolkit) => (
              <button
                key={toolkit.id}
                type="button"
                className="start-kit"
                aria-pressed={isOn(toolkit)}
                data-toolkit={toolkit.id}
                disabled={busy}
                onClick={() => setSwitched({ ...switched, [toolkit.id]: !isOn(toolkit) })}
              >
                <span className="start-kit-head">
                  <ToolkitLogo name={toolkit.name} icon={toolkit.icon} size={20} />
                  <b>{toolkit.name}</b>
                </span>
                <small>{toolkit.description}</small>
                <span className="start-switch" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <StartChoice disabled={busy} />
        <DropZone files={files} onFiles={setFiles} />
      </div>
    </div>
  )
}
