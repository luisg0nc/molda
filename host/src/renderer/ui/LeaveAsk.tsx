import { leaveAskActions, useLeaveAsk } from '../state/leaveAsk'
import { Confirm } from './Confirm'

/**
 * The yes before a quit or a close loses a long build: it stands from what the person pressed to leave, whatever the
 * window shows. The yes is in the failure's colour, since the build is lost.
 */
export function LeaveAsk() {
  const asked = useLeaveAsk()
  if (!asked) return null
  return (
    <Confirm key={asked.id} label={asked.label} accept={asked.accept} cancel={asked.cancel} onAccept={() => leaveAskActions.answer(true)} onCancel={() => leaveAskActions.answer(false)}>
      {asked.lines.map((line, i) => (
        <span key={i} className="confirm-line">
          {line}
        </span>
      ))}
    </Confirm>
  )
}
