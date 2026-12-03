// "Remove item", at the head of an item's page and in its card's menu on the Map: a question that says first what stays
// (the item's folder and files) and what goes with it (its links, and the entries on them and on the item).

import { useRef, useState } from 'react'
import { type ItemRemovalCounts, removalWords } from '../../shared/itemRemoval'
import { useAct } from './brief/act'
import { Confirm } from './Confirm'

/** The question itself, once main has said what would go. */
export function RemovalQuestion({ itemId, counts, anchor, onNo, onYes }: { itemId: string; counts: ItemRemovalCounts; /** What it stands from. */ anchor: HTMLElement | null; onNo: () => void; onYes: () => void }) {
  const said = removalWords(itemId, counts)
  return (
    <Confirm label={said.question} accept="Remove" cancel="Keep it" anchor={anchor} onCancel={onNo} onAccept={onYes}>
      {`${said.stays} ${said.goes}`}
    </Confirm>
  )
}

export function RemoveItem({ projectId, itemId, onRemoved }: { projectId: string; itemId: string; onRemoved: () => void }) {
  const act = useAct()
  /** What would go, once main has said, while the person is asked. */
  const [counts, setCounts] = useState<ItemRemovalCounts | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        className="molda-button molda-button-quiet item-remove"
        disabled={act.busy}
        onClick={() => act.run(async () => setCounts(await window.molda.items.removal(projectId, itemId)))}
      >
        Remove item
      </button>
      {act.problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {act.problem}
        </p>
      )}
      {counts && (
        <RemovalQuestion
          itemId={itemId}
          counts={counts}
          anchor={button.current}
          onNo={() => setCounts(null)}
          onYes={() => {
            setCounts(null)
            act.run(() => window.molda.items.remove(projectId, itemId), onRemoved)
          }}
        />
      )}
    </>
  )
}
