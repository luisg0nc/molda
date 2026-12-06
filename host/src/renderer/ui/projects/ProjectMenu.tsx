// The menu of a project's card in the Projects room: Rename, Show in folder, Archive (Put back, of an archived one),
// Remove from list, and after a rule Move to Trash…. It stands from the card's "…" button as the Map card's does, and
// has the same keys (`useMenu`).

import { Fragment, useEffect } from 'react'
import { Popover } from '../Popover'
import { useMenu } from '../useMenu'

export type ProjectAct = 'rename' | 'reveal' | 'archive' | 'forget' | 'trash'

export interface ProjectMenuItem {
  act: ProjectAct
  label: string
  /** A rule is drawn before it: it is the one choice that moves something that is not MOLDA's. */
  ruled?: true
}

/** What the menu of a card whose folder is there has. */
export function projectMenuItems({ archived }: { archived: boolean }): ProjectMenuItem[] {
  return [
    { act: 'rename', label: 'Rename' },
    { act: 'reveal', label: 'Show in folder' },
    { act: 'archive', label: archived ? 'Put back' : 'Archive' },
    { act: 'forget', label: 'Remove from list' },
    { act: 'trash', label: 'Move to Trash…', ruled: true }
  ]
}

export interface ProjectMenuProps {
  /** What the project is called. */
  name: string
  archived: boolean
  /** The "…" button it stands from, which the keys go back to. */
  anchor: HTMLElement | null
  onChoose: (act: ProjectAct) => void
  onClose: () => void
}

export function ProjectMenu({ name, archived, anchor, onChoose, onClose }: ProjectMenuProps) {
  const { shown, button, menu, onKeyDown } = useMenu(0, true)
  button.current = anchor as HTMLButtonElement | null
  useEffect(() => {
    if (!shown) onClose()
  }, [shown])
  return (
    <Popover anchor={anchor} width={208} role="presentation" className="project-menu-card" onClose={onClose}>
      <div ref={menu} className="project-menu-list" role="menu" aria-label={`Menu of ${name}`} onKeyDown={onKeyDown}>
        {projectMenuItems({ archived }).map((one) => (
          <Fragment key={one.act}>
            {one.ruled && <div className="project-menu-rule" role="separator" />}
            <button type="button" role="menuitem" className="menu-item project-menu-item" onClick={() => onChoose(one.act)}>
              {one.label}
            </button>
          </Fragment>
        ))}
      </div>
    </Popover>
  )
}
