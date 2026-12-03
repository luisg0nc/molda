// The menus of the Map: a card's (Open, "Link to…", Rebuild and "Remove item") and a link tag's (Open and "Edit
// words"). Each stands from what it is of, and is drawn off the board, which is transformed and clips. Beside an item is
// the key that does the same on the card or the tag.

import { useEffect } from 'react'
import { hint, type KeyId } from '../../../shared/keys'
import { Popover } from '../Popover'
import { useMenu } from '../useMenu'

export type CardAct = 'open' | 'link' | 'rebuild' | 'remove'
export type LinkAct = 'open' | 'words'

interface MenuItem<A> {
  act: A
  label: string
  key?: KeyId
}

/** What a card's menu has, of an item that builds or not, with another item to link it to or none. */
export function cardMenuItems({ built, canLink }: { built: boolean; canLink: boolean }): Array<MenuItem<CardAct>> {
  return [
    { act: 'open', label: 'Open' },
    ...(canLink ? [{ act: 'link' as const, label: 'Link to…', key: 'board.link' as const }] : []),
    ...(built ? [{ act: 'rebuild' as const, label: 'Rebuild', key: 'board.rebuild' as const }] : []),
    { act: 'remove', label: 'Remove item' }
  ]
}

interface MenuProps<A> {
  /** What the keys go back to, and what it stands from. */
  anchor: HTMLElement | null
  onChoose: (act: A) => void
  onClose: () => void
  /** Another for each place the anchor has been moved to. */
  moved?: string
}

export function CardMenu({ itemId, built, canLink, ...menu }: MenuProps<CardAct> & { itemId: string; built: boolean; canLink: boolean }) {
  return <BoardMenu name={itemId} items={cardMenuItems({ built, canLink })} {...menu} />
}

const LINK_ITEMS: Array<MenuItem<LinkAct>> = [
  { act: 'open', label: 'Open' },
  { act: 'words', label: 'Edit words', key: 'board.words' }
]

export function LinkMenu(menu: MenuProps<LinkAct> & { /** What the link is called. */ name: string }) {
  return <BoardMenu items={LINK_ITEMS} {...menu} />
}

function BoardMenu<A extends string>({ name, items, anchor, onChoose, onClose, moved }: MenuProps<A> & { name: string; items: ReadonlyArray<MenuItem<A>> }) {
  const { shown, button, menu, onKeyDown } = useMenu(0, true)
  button.current = anchor as HTMLButtonElement | null
  useEffect(() => {
    if (!shown) onClose()
  }, [shown])
  return (
    <Popover anchor={anchor} moved={moved} width={208} role="presentation" className="map-menu-card" onClose={onClose}>
      <div ref={menu} className="map-menu-list" role="menu" aria-label={`Menu of ${name}`} onKeyDown={onKeyDown}>
        {items.map((one) => (
          <button key={one.act} type="button" role="menuitem" className="menu-item map-menu-item" onClick={() => onChoose(one.act)}>
            <span>{one.label}</span>
            {one.key && <kbd aria-hidden="true">{hint(one.key)}</kbd>}
          </button>
        ))}
      </div>
    </Popover>
  )
}
