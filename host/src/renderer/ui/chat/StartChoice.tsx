import { useEffect, useState } from 'react'
import { type ChatModel, type Effort, effortsOf } from '../../../shared/chat'
import { reason } from '../reason'
import { chosen, pointerChoice } from '../typing'
import { EFFORT_LABEL } from './EffortMenu'

/**
 * The model and effort a new chat starts on, offered where no session exists yet (the start of a chat, and "What are
 * you making?"). The list is the kept one (`models.json`); a choice is kept for this computer (`config.json`) and
 * is what the next start passes to Claude Code. "Default" is the person's own: MOLDA then passes nothing. A kept model
 * the list no longer has is shown as the default, which is what the start will use.
 */
export function StartChoice({ disabled = false }: { disabled?: boolean }) {
  const [models, setModels] = useState<readonly ChatModel[]>([])
  const [model, setModel] = useState<string | undefined>(undefined)
  const [effort, setEffort] = useState<Effort | undefined>(undefined)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([window.molda.chat.models(), window.molda.chat.choice()]).then(
      ([list, kept]) => {
        if (!live) return
        setModels(list)
        setModel(kept.model)
        setEffort(kept.effort)
      },
      () => {}
    )
    return () => {
      live = false
    }
  }, [])

  const known = model !== undefined && models.some((m) => m.value === model)
  const efforts = effortsOf(models, known ? model : undefined)
  const shownEffort = effort !== undefined && efforts.includes(effort) ? effort : undefined
  const keep = (choice: { model?: string | null; effort?: Effort | null }): void => {
    setProblem(null)
    window.molda.chat.setChoice(choice).catch((e: unknown) => setProblem(reason(e)))
  }
  if (models.length === 0) return null
  return (
    <div className="start-choice" role="group" aria-label="Model and effort for new chats">
      <label className="start-choice-field">
        <span className="start-choice-name">Model</span>
        <select
          className="session-menu-field-select num"
          aria-label="Model for new chats"
          value={known ? model : ''}
          disabled={disabled}
          onPointerDown={pointerChoice.onPointerDown}
          onKeyDown={pointerChoice.onKeyDown}
          onChange={(e) => {
            const next = e.target.value === '' ? undefined : e.target.value
            setModel(next)
            keep({ model: next ?? null })
            chosen(e.currentTarget)
          }}
        >
          <option value="">Default model</option>
          {models.map((m) => (
            <option key={m.value} value={m.value}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
      {efforts.length > 0 && (
        <label className="start-choice-field">
          <span className="start-choice-name">Effort</span>
          <select
            className="session-menu-field-select"
            aria-label="Effort for new chats"
            value={shownEffort ?? ''}
            disabled={disabled}
            onPointerDown={pointerChoice.onPointerDown}
            onKeyDown={pointerChoice.onKeyDown}
            onChange={(e) => {
              const next = e.target.value === '' ? undefined : (e.target.value as Effort)
              setEffort(next)
              keep({ effort: next ?? null })
              chosen(e.currentTarget)
            }}
          >
            <option value="">Default effort</option>
            {efforts.map((one) => (
              <option key={one} value={one}>
                {EFFORT_LABEL[one]}
              </option>
            ))}
          </select>
        </label>
      )}
      {problem !== null && (
        <span className="chat-problem selectable" role="alert">
          {problem}
        </span>
      )}
    </div>
  )
}
