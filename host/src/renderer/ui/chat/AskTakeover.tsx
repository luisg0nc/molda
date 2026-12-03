import { type HTMLAttributes, type ReactNode, useEffect, useRef } from 'react'
import { animate } from '../../motion'
import { isEditable } from './typing'

/** The asks that have had the focus once: a pane drawn again (another project shown and back) does not take it again. */
const focused = new Set<string>()

/**
 * What an ask is at the chat's foot: a raised block with a bar of the accent along its top, since it wants the person,
 * that slides up as it comes (`motion.ts`). The request of the agent's (`AskCard`) and MOLDA's own question
 * (`QuestionCard`) are both this block, with their own contents. It takes the focus once, when it first appears,
 * unless the person is writing, or has the cursor in the box or in any other field: the focus is not stolen from typing.
 */
export function Takeover({ ask, focusKey, className, children, ...rest }: { ask: 'request' | 'question'; focusKey: string; className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (card.current) animate({ targets: card.current, translateY: { from: 40 }, opacity: { from: 0 }, duration: 400, ease: 'out(3)' })
  }, [])
  useEffect(() => {
    if (focused.has(focusKey)) return
    focused.add(focusKey)
    const box = document.querySelector<HTMLTextAreaElement>('[data-chat-composer]')
    if (box && (box.value !== '' || document.activeElement === box)) return
    // Not from any field the person is in (a list, a slider): a digit typed next would answer.
    if (isEditable(document.activeElement)) return
    card.current?.focus({ preventScroll: true })
    // Once, when it appears.
  }, [])
  return (
    <section ref={card} className={`ask-takeover${className ? ` ${className}` : ''}`} data-ask-takeover={ask} tabIndex={-1} {...rest}>
      {children}
    </section>
  )
}

/** A line that stands in the transcript where a request is that waits at the foot. */
export function WaitsBelow() {
  return (
    <p className="chat-ask-below" role="note">
      Claude Code waits for your answer, below
    </p>
  )
}
