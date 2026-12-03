import { useEffect } from 'react'
import { connectItemAsk, itemAskActions, useItemAsk } from '../state/itemAsk'
import { Confirm } from './Confirm'

/** The yes before an item that a toolkit's UI asked for: it stands from what the person pressed there. */
export function ItemAsk({ projectId }: { projectId: string }) {
  const asked = useItemAsk()
  useEffect(() => connectItemAsk(projectId), [projectId])
  if (!asked) return null
  return (
    <Confirm key={asked.id} label={asked.label} accept="Make it" cancel="Cancel" tone="ink" onAccept={() => itemAskActions.answer(true)} onCancel={() => itemAskActions.answer(false)}>
      {asked.lines.map((line, i) => (
        <span key={i} className="confirm-line selectable">
          {line}
        </span>
      ))}
    </Confirm>
  )
}
