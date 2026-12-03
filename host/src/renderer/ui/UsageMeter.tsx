import { type Ref, useEffect, useRef } from 'react'
import type { ChatMeta } from '../../shared/chat'
import { useChat } from '../state/chat'
import { useStore } from '../state/store'
import { usageActions, useUsage } from '../state/usage'
import { Popover } from './Popover'
import { UsagePage } from './usage/UsagePage'

/**
 * The share of the session's window used, in percent: what its last request held against the window of its model, as
 * the CLI says both. Null with no session, or before the CLI has said.
 */
export function shareUsed(meta: ChatMeta | undefined): number | null {
  const context = meta?.context
  return context && context.window > 0 ? Math.min(100, Math.round((100 * context.used) / context.window)) : null
}

export function MeterButton({ share, shown, onPress, button }: { share: number | null; shown: boolean; onPress: () => void; button?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={button}
      type="button"
      className="usage-meter"
      aria-haspopup="dialog"
      aria-expanded={shown}
      title={share === null ? 'What this project spent' : `${share} % of the session's context window is used. What this project spent`}
      onClick={onPress}
    >
      Usage
      {share !== null && (
        <>
          <span className="usage-meter-bar" aria-hidden="true">
            <i style={{ width: `${share}%` }} />
          </span>
          <span className="usage-meter-share num"> {share} %</span>
        </>
      )}
    </button>
  )
}

/** The status line's meter. A press opens what the project spent, in a popover; a press outside, or Escape, puts it away. */
export function UsageMeter() {
  const sessionId = useStore((s) => s.session?.sessionId)
  const chat = useChat(sessionId)
  const shown = useUsage((s) => s.shown)
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!shown) return
    card.current?.focus({ preventScroll: true })
    const away = (e: PointerEvent): void => {
      const at = e.target as Element
      // "Open in Usage" under a large turn opens it: its press does not put it away.
      if (!card.current?.contains(at) && !button.current?.contains(at) && !at.closest('.usage-why-open')) usageActions.hide()
    }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [shown])

  return (
    <>
      <MeterButton button={button} share={shareUsed(chat?.meta)} shown={shown} onPress={() => (shown ? usageActions.hide() : usageActions.show())} />
      {shown && (
        <Popover anchor={button.current} side="above" width={760} aria-label="Usage" className="usage-card" onClose={usageActions.hide}>
          <div ref={card} className="usage-card-body" tabIndex={-1}>
            <UsagePage />
          </div>
        </Popover>
      )}
    </>
  )
}
