// "Go back to #12": what going back to a build of an item would do, asked of main and shown, with the person's two
// answers. What cannot be done is said in the answers' place. Main keeps the plan it showed, and holds the yes to it.

import { useEffect, useId, useRef, useState } from 'react'
import type { GoBackShown } from '../../shared/bridge/goBack'
import { Popover } from './Popover'
import { reason } from './reason'

export interface GoBackCardProps {
  item: string
  number: number
  /** What main says it would do; null until it has. */
  shown: GoBackShown | null
  /** Why the yes was refused, if it was. */
  refusal: string | null
  /** The yes has been said, and not answered yet. */
  going: boolean
  /** The button that asked. */
  anchor: HTMLElement | null
  onAccept: () => void
  onClose: () => void
}

function Files({ label, paths }: { label: string; paths: string[] }) {
  if (paths.length === 0) return null
  return (
    <>
      <p>{label}:</p>
      <ul className="go-back-files selectable" aria-label={label}>
        {paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
    </>
  )
}

export function GoBackCard({ item, number, shown, refusal, going, anchor, onAccept, onClose }: GoBackCardProps) {
  const why = refusal ?? shown?.refusal ?? null
  return (
    <GoBackPopover title={`Go back to #${number}`} anchor={anchor} onClose={onClose}>
      {why !== null ? (
        <>
          <p className="go-back-refusal selectable" role="alert">
            {why}
          </p>
          <div className="confirm-actions">
            <button type="button" className="molda-button" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <>
          {shown === null && <p>Looking at the files of {item}…</p>}
          {shown !== null && shown.write.length === 0 && shown.remove.length === 0 && (
            <p>
              The files of {item} are already as #{number} had them.
            </p>
          )}
          {shown !== null && (
            <>
              <Files label="Files written back" paths={shown.write} />
              <Files label="Files removed" paths={shown.remove} />
              <Files label="Shared files that stay as they are" paths={shown.shared} />
              {shown.shared.length > 0 && <p>Other items use them, so going back does not write them.</p>}
              <p>{item} is then built again, as a new build. No build is lost.</p>
            </>
          )}
          <div className="confirm-actions">
            <button type="button" className="molda-button" data-first-focus="" onClick={onClose}>
              Keep as it is
            </button>
            {shown !== null && (
              <button type="button" className="molda-button confirm-accept" disabled={going} onClick={onAccept}>
                Go back
              </button>
            )}
          </div>
        </>
      )}
    </GoBackPopover>
  )
}

/** The question's popover. As it opens, the focus goes to the answer that changes nothing, as in `Confirm`. */
function GoBackPopover({ title, anchor, onClose, children }: { title: string; anchor: HTMLElement | null; onClose: () => void; children: React.ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => body.current?.querySelector<HTMLElement>('[data-first-focus]')?.focus(), [])
  return (
    <Popover className="confirm" role="alertdialog" aria-labelledby={id} anchor={anchor} width={320} onClose={onClose}>
      <div ref={body} className="go-back">
        <h3 className="confirm-title" id={id}>
          {title}
        </h3>
        {children}
      </div>
    </Popover>
  )
}

export interface GoBackProps {
  projectId: string
  item: string
  number: number
  anchor: HTMLElement | null
  /** Done, or left as it is. */
  onClose: () => void
}

export function GoBack({ projectId, item, number, anchor, onClose }: GoBackProps) {
  const [shown, setShown] = useState<GoBackShown | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [going, setGoing] = useState(false)

  useEffect(() => {
    let current = true
    window.molda.goBack.plan(projectId, item, number).then(
      (plan) => current && setShown(plan),
      (e: unknown) => current && setRefusal(reason(e))
    )
    return () => {
      current = false
    }
  }, [projectId, item, number])

  const accept = (): void => {
    setGoing(true)
    window.molda.goBack.go(projectId, item, number).then(
      (done) => (done.ok ? onClose() : setRefusal(done.refusal)),
      (e: unknown) => setRefusal(reason(e))
    )
  }

  return <GoBackCard item={item} number={number} shown={shown} refusal={refusal} going={going} anchor={anchor} onAccept={accept} onClose={onClose} />
}
