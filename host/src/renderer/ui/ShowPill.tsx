// What the window says of what Claude shows: over the page, that Claude took the view, with the way back; under the
// chat, what Claude asked to show while the person was busy.

import { useEffect, useRef } from 'react'
import { animate } from '../motion'
import type { Offer } from '../state/nav'

export function ShowPill({ showing, onBack }: { showing: string | null; onBack: () => void }) {
  const pill = useRef<HTMLDivElement>(null)
  const there = showing !== null
  // It drops in as it comes up; what it names may change after, and it stays put.
  useEffect(() => {
    if (pill.current) animate({ targets: pill.current, translateY: [-16, 0], opacity: [0, 1], duration: 420, ease: 'outBack' })
  }, [there])
  if (showing === null) return null
  return (
    <div ref={pill} className="show-pill" role="status">
      <span className="show-dot" aria-hidden="true" />
      <span>
        Claude is showing <span className="show-ref num">{showing}</span>
      </span>
      <button type="button" className="molda-button molda-button-quiet show-pill-back" onClick={onBack}>
        Back to my view
      </button>
    </div>
  )
}

export function ShowOffer({ offer, onShow, onNotNow }: { offer: Offer | null; onShow: () => void; onNotNow: () => void }) {
  if (offer === null) return null
  return (
    <div className="show-offer" role="status">
      <span>
        Claude wants to show <span className="show-ref num">{offer.ref ?? offer.view}</span>
      </span>
      <button type="button" className="molda-button" onClick={onShow}>
        Show
      </button>
      <button type="button" className="molda-button molda-button-quiet" onClick={onNotNow}>
        Not now
      </button>
    </div>
  )
}
