// Adding a toolkit, in the Toolkits room: the tag with its button, the card of the three things one may be added from,
// and the question main asks about what was staged. Main does all of it; the window says what was chosen, and yes or
// no to what main says it staged.

import { type FormEvent, useEffect, useRef, useState } from 'react'
import { APP_TITLE } from '../../shared/app'
import type { AddHow, ToolkitQuestion } from '../../shared/toolkits'
import { shownAt } from '../state/home'
import type { Downloading } from '../state/toolkits'
import { Confirm } from './Confirm'
import { Button } from './kit/Button'
import { Field } from './kit/Field'
import { Tag } from './kit/Tag'
import { Popover } from './Popover'
import { ToolkitLogo } from './ToolkitLogo'

const TRUST = 'A toolkit runs code on this computer, as an editor extension does. Add one only if you trust who made it.'

export interface AddChoicesProps {
  onAdd: (how: AddHow) => void
  /** Puts the card away. */
  onClose: () => void
}

/** What the add button offers: a folder, an archive's file, or the https address of an archive. */
export function AddChoices({ onAdd, onClose }: AddChoicesProps) {
  const [byAddress, setByAddress] = useState(false)
  const [url, setUrl] = useState('')
  const first = useRef<HTMLDivElement>(null)
  // The card takes the focus as it opens, and the field as it comes.
  useEffect(() => first.current?.querySelector<HTMLElement>('input, button')?.focus(), [byAddress])
  const choose = (how: AddHow): void => {
    onClose()
    onAdd(how)
  }
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (url.trim() !== '') choose({ url: url.trim() })
  }
  return (
    <div ref={first} className="toolkit-choices">
      {byAddress ? (
        <form onSubmit={submit} noValidate>
          <Field
            type="url"
            label="Address of a .tgz archive"
            aria-label="The https address of a toolkit's archive"
            placeholder="https://"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
          />
          <Button type="submit" variant="ink" disabled={url.trim() === ''}>
            Add
          </Button>
        </form>
      ) : (
        <>
          <Button onClick={() => choose('folder')}>From a folder</Button>
          <Button onClick={() => choose('file')}>From a file</Button>
          <Button onClick={() => setByAddress(true)}>From an address</Button>
        </>
      )}
    </div>
  )
}

/** A copy of the id other than the one asked about, as the question names it. */
const named = ({ version, builtIn }: { version: string; builtIn: boolean }): string => (builtIn ? `${version}, which came with ${APP_TITLE}` : `the added ${version}`)

const STOPPED = 'Its builds and jobs that run now are stopped.'

/**
 * What the question says: the trust words, where it came from, an archive's SHA-256, and what a yes would do: what it
 * replaces, what that is running it stops, and, of one that would not run, which would in its place.
 */
export function AskedAbout({ asked }: { asked: ToolkitQuestion }) {
  return (
    <>
      <span className="confirm-line">{TRUST}</span>
      <span className="confirm-line toolkit-asked selectable">
        From <span className="num">{shownAt(asked.from)}</span>
      </span>
      {asked.sha256 !== undefined && (
        <span className="confirm-line toolkit-asked selectable">
          SHA-256 <span className="num">{asked.sha256}</span>
        </span>
      )}
      {asked.replaces !== undefined && (
        <span className="confirm-line toolkit-asked">
          This replaces {asked.replaces}.{asked.stops?.replaced ? ` ${STOPPED}` : ''}
        </span>
      )}
      {asked.stops && !asked.stops.replaced && (
        <span className="confirm-line toolkit-asked">
          This takes the place of {named(asked.stops)}
          {asked.stops.builtIn ? ' and runs now' : ', which runs now'}. {STOPPED}
        </span>
      )}
      {asked.behind && (
        <span className="confirm-line toolkit-asked">
          It will be kept, but it will not be the one that runs: {APP_TITLE} picks{' '}
          {asked.behind.builtIn ? `${asked.behind.version}, which came with it` : named(asked.behind)}.
        </span>
      )}
    </>
  )
}

/** A size as a person reads one. */
const size = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** How far the download is, with a bar where the whole is known, and the way to stop it. */
export function DownloadLine({ downloading, onCancel }: { downloading: Downloading; onCancel: () => void }) {
  const { bytes, total, from } = downloading
  return (
    <div className="toolkit-download">
      <p className="toolkit-more num">
        Downloading: {size(bytes)}
        {total === undefined ? '' : ` of ${size(total)}`}
      </p>
      {total !== undefined && <progress aria-label={`Downloading ${from}`} max={total} value={bytes} />}
      <Button onClick={onCancel}>Cancel</Button>
    </div>
  )
}

export interface AddToolkitProps {
  /** One is being added: nothing else is chosen meanwhile. */
  adding: boolean
  /** How far the download of the one being added is. */
  downloading: Downloading | null
  /** Why the last one was not added, or not removed. */
  problem: string | null
  /** What to ask before a toolkit is added. */
  asked: ToolkitQuestion | null
  onAdd: (how: AddHow) => void
  onAnswer: (yes: boolean) => void
  onCancelDownload: () => void
}

export function AddToolkit({ adding, downloading, problem, asked, onAdd, onAnswer, onCancelDownload }: AddToolkitProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [choosing, setChoosing] = useState(false)
  return (
    <>
      <Tag as="section" className="toolkit-add" aria-labelledby="toolkit-add-head">
        <h2 id="toolkit-add-head">From a folder, a file or an address</h2>
        <p className="toolkit-trust">{TRUST}</p>
        <button
          ref={setButton}
          type="button"
          className="molda-button molda-button-ink"
          aria-haspopup="dialog"
          aria-expanded={choosing}
          disabled={adding}
          onClick={() => setChoosing((now) => !now)}
        >
          Add a toolkit
        </button>
        {choosing && !adding && (
          <Popover aria-label="Add a toolkit" anchor={button} onClose={() => setChoosing(false)}>
            <AddChoices onAdd={onAdd} onClose={() => setChoosing(false)} />
          </Popover>
        )}
        {downloading && <DownloadLine downloading={downloading} onCancel={onCancelDownload} />}
        {problem !== null && (
          <p className="toolkit-problem selectable" role="alert">
            {problem}
          </p>
        )}
      </Tag>
      {asked && (
        <Confirm
          key={asked.ask}
          label={`Add ${asked.name} ${asked.version}?`}
          mark={<ToolkitLogo name={asked.name} icon={asked.icon} size={24} />}
          accept="Add"
          tone="ink"
          cancel="Cancel"
          anchor={button}
          onAccept={() => onAnswer(true)}
          onCancel={() => onAnswer(false)}
        >
          <AskedAbout asked={asked} />
        </Confirm>
      )}
    </>
  )
}
