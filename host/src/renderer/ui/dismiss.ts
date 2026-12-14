import { type RefObject, useEffect, useRef } from 'react'
import { pressed } from '../state/keys'

/**
 * A card that stands from a button, put away by a press outside both. Escape is the card's own to hear (`Popover`):
 * this hears it where the focus has left the card with it still up, on the button or on nothing, as when the switch
 * that had it is greyed while it is set. A key meant for a field is left to it.
 *
 * With `back`, a press on nothing that takes the focus gives it back to the button, once the press is over: the press
 * itself would leave it on nothing.
 */
export function useDismiss(shown: boolean, card: RefObject<Element | null>, button: () => HTMLElement | null, close: () => void, back = false): void {
  const latest = useRef({ button, close, back })
  latest.current = { button, close, back }
  useEffect(() => {
    if (!shown) return
    const away = (e: PointerEvent): void => {
      const at = e.target as Element
      const from = latest.current.button()
      // All of the card: its padding, border and stem are round what the ref holds.
      const whole = card.current?.closest('.popover') ?? card.current
      if (whole?.contains(at) || from?.contains(at)) return
      latest.current.close()
      if (latest.current.back) window.addEventListener('pointerup', () => document.activeElement === document.body && from?.focus({ preventScroll: true }), { capture: true, once: true })
    }
    const escape = (e: KeyboardEvent): void => {
      if (!pressed(e, 'sheet.close') || (e.target !== document.body && e.target !== latest.current.button())) return
      e.preventDefault()
      latest.current.close()
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', escape)
    }
  }, [shown, card])
}
