// The one button of the project's toolkits, at the head of the chat beside the agent's mark: how many are switched
// on, and one light, the worst of theirs. A press opens the list of them (`ProjectToolkits.tsx`); a pointer over it
// shows its words and no more.

import { useEffect, useRef, useState } from 'react'
import type { ProjectToolkit, ToolkitLight } from '../../shared/toolkits'
import { useDismiss } from './dismiss'
import { Popover } from './Popover'
import { lightWords, ProjectToolkits, type ProjectToolkitsProps } from './ProjectToolkits'

/** The lights, best first. */
const WORSE: readonly ToolkitLight[] = ['ok', 'wait', 'warn', 'fail']

/** What the button shows and says: the count switched on, and the worst light of those, in that toolkit's words. */
export function toolkitsSummary(toolkits: readonly ProjectToolkit[]): { on: number; light: ToolkitLight | null; words: string } {
  const on = toolkits.filter((t) => t.on)
  if (on.length === 0) return { on: 0, light: null, words: 'Toolkits: none switched on' }
  const worst = on.reduce((a, b) => (WORSE.indexOf(b.light) > WORSE.indexOf(a.light) ? b : a))
  return { on: on.length, light: worst.light, words: `Toolkits: ${on.length} switched on, ${lightWords(worst)}` }
}

export interface ToolkitsButtonProps extends ProjectToolkitsProps {
  /** The list is being opened: what it says is asked for anew. */
  onShow: () => void
}

export function ToolkitsButton({ onShow, onOpen, onRoom, ...list }: ToolkitsButtonProps) {
  const [shown, setShown] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const { on, light, words } = toolkitsSummary(list.toolkits)

  useEffect(() => {
    if (shown) card.current?.querySelector<HTMLElement>('input, a')?.focus({ preventScroll: true })
  }, [shown])
  useDismiss(shown, card, () => button.current, () => setShown(false))

  /** Off to the Toolkits room, which takes the page's place: the list goes first. */
  const leave = (go: () => void): void => {
    setShown(false)
    go()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="molda-button molda-button-quiet session-toolkits"
        aria-label={words}
        title={words}
        aria-haspopup="dialog"
        aria-expanded={shown}
        onClick={() => {
          if (!shown) onShow()
          setShown(!shown)
        }}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 6h12v7.5H2zM5.5 6V3.5h5V6M2 9.5h12" />
        </svg>
        <span className="num">{on}</span>
        {light && <span className="toolkit-light" data-light={light} aria-hidden="true" />}
      </button>
      {shown && (
        <Popover anchor={button.current} width={304} aria-label="Toolkits of this project" className="toolkits-card" onClose={() => setShown(false)}>
          <div ref={card}>
            <ProjectToolkits {...list} onOpen={(id) => leave(() => onOpen(id))} onRoom={() => leave(onRoom)} />
          </div>
        </Popover>
      )}
    </>
  )
}
