import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Popover } from './Popover'

/** The element the person pressed to ask for the question: what has the focus as it is asked. */
function pressedElement(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

/**
 * A question asked in place, before something that cannot be undone or that needs the person's yes: a popover that
 * stands from the button that asked it, with a stem to it (`Popover`), not a window over the app. The button that
 * changes nothing has the focus, and Escape presses it. The yes is in the failure's colour, and in ink (`tone`) where
 * nothing is destroyed. `anchor` is the button; left out, it is the element that had the focus when the question came,
 * which is the button that was pressed.
 */
export function Confirm(props: { label: string; /** A picture before the label, which says what it needs by itself. */ mark?: ReactNode; children: ReactNode; accept: string; cancel: string; tone?: 'ink'; onAccept: () => void; onCancel: () => void; anchor?: HTMLElement | null }) {
  const cancel = useRef<HTMLButtonElement>(null)
  const title = useId()
  const [pressed] = useState(pressedElement)
  const anchor = props.anchor === undefined ? pressed : props.anchor
  useEffect(() => cancel.current?.focus(), [])

  return (
    <Popover className="confirm" role="alertdialog" aria-labelledby={title} anchor={anchor} width={290} onClose={props.onCancel}>
      <h3 className="confirm-title" id={title}>
        {props.mark}
        {props.label}
      </h3>
      <p>{props.children}</p>
      <div className="confirm-actions">
        <button type="button" className="molda-button" ref={cancel} onClick={props.onCancel}>
          {props.cancel}
        </button>
        <button type="button" className={props.tone === 'ink' ? 'molda-button molda-button-ink' : 'molda-button confirm-accept'} onClick={props.onAccept}>
          {props.accept}
        </button>
      </div>
    </Popover>
  )
}
