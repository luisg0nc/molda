// The list of a project's toolkits, which the button at the head of the chat opens (`ToolkitsButton.tsx`) and the
// project's panel holds (`ProjectPanel.tsx`): each a switch, on or off for the open project, beside it a light that
// says how it stands, and under it what the chat that runs holds of it where that is something else.

import type { ProjectToolkit } from '../../shared/toolkits'
import { Button } from './kit/Button'
import { NavLink } from './NavLink'
import { ToolkitLogo } from './ToolkitLogo'

/** What is said under a switch of the chat that runs, which keeps what it was given when it started. */
const IN_CHAT: Record<NonNullable<ProjectToolkit['chat']>, string> = {
  next: 'Claude gets it in the next chat',
  kept: 'Claude keeps its tools until this chat ends'
}

/** How a toolkit stands, in the words its light says. `ready` and not green: a check it can do without has failed. */
export const lightWords = ({ state, light }: ProjectToolkit): string => `${state}${light === 'warn' && state === 'ready' ? ', an optional check failed' : ''}`

/** One light. Its words are its name and its tooltip. One that is not green leads to the toolkit in the Toolkits room. */
function Light({ toolkit, onOpen }: { toolkit: ProjectToolkit; onOpen: () => void }) {
  const words = `${toolkit.name}, ${lightWords(toolkit)}`
  const { light } = toolkit
  return light === 'ok' ? (
    <span className="toolkit-light" data-light={light} role="img" aria-label={words} title={words} />
  ) : (
    <button type="button" className="toolkit-light" data-light={light} aria-label={words} title={words} onClick={onOpen} />
  )
}

export interface ProjectToolkitsProps {
  toolkits: ProjectToolkit[]
  /** One is being switched, or a chat is being started: nothing takes a click until it has been. */
  busy: boolean
  problem: string | null
  /** The chat that runs was given what no longer holds. */
  offerRestart: boolean
  onSet: (id: string, on: boolean) => void
  onRestart: () => void
  /** Begins another conversation, which is given what is on now. */
  onNewChat: () => void
  /** A light that is not green was pressed. */
  onOpen: (id: string) => void
  /** The link to the Toolkits room. */
  onRoom: () => void
  /** Where there is the width for it: the light's words beside it, and how many are switched on at the head. */
  said?: boolean
}

export function ProjectToolkits({ toolkits, busy, problem, offerRestart, onSet, onRestart, onNewChat, onOpen, onRoom, said = false }: ProjectToolkitsProps) {
  const differs = toolkits.some((t) => t.chat !== undefined)
  const on = toolkits.filter((t) => t.on).length
  return (
    <section className="project-toolkits" aria-label="Toolkits">
      {said ? (
        <h2>
          Toolkits <small>{`${on || 'none'} switched on`}</small>
        </h2>
      ) : (
        <h2>Toolkits</h2>
      )}
      <ul>
        {toolkits.map((t) => (
          <li key={t.id} className="project-toolkit" data-toolkit={t.id}>
            <label>
              <input type="checkbox" checked={t.on} disabled={busy} onChange={(e) => onSet(t.id, e.target.checked)} />
              <ToolkitLogo name={t.name} icon={t.icon} size={16} />
              <span>{t.name}</span>
            </label>
            <Light toolkit={t} onOpen={() => onOpen(t.id)} />
            {said && (
              // The light says it already, by its name.
              <span className="project-toolkit-said" data-light={t.light} aria-hidden="true">
                {lightWords(t)}
              </span>
            )}
            {t.chat && <p className="project-toolkit-chat">{IN_CHAT[t.chat]}</p>}
          </li>
        ))}
      </ul>
      {(offerRestart || differs) && (
        <div className="project-toolkits-offers">
          {offerRestart && (
            <Button disabled={busy} onClick={onRestart}>
              Restart the chat to use it
            </Button>
          )}
          {differs && (
            <Button disabled={busy} onClick={onNewChat}>
              New chat
            </Button>
          )}
        </div>
      )}
      {problem !== null && (
        <p className="project-toolkits-problem selectable" role="alert">
          {problem}
        </p>
      )}
      <NavLink className="project-toolkits-room" current={false} onFollow={onRoom}>
        Toolkits room
      </NavLink>
    </section>
  )
}
