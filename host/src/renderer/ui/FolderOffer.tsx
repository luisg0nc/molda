// What the toolkits know of the folder that was just opened, which has no project file: one block for each that offers,
// each taken or not, and then the person's yes, or the folder opened empty, which writes nothing.

import { useState } from 'react'
import type { OfferShown } from '../../shared/bridge/folders'
import { useAct } from './brief/act'
import { Button } from './kit/Button'

export function FolderOffer({ offers, onTake, onLeave }: {
  offers: OfferShown[]
  /** The toolkits whose offers are taken, in the order shown. */
  onTake: (toolkits: string[]) => unknown
  onLeave: () => unknown
}) {
  /** The offers the person has put off; every one is on at first. */
  const [off, setOff] = useState<readonly string[]>([])
  const act = useAct()
  const taken = offers.map((one) => one.toolkit).filter((id) => !off.includes(id))
  return (
    <section className="folder-offer" aria-label="A folder a toolkit knows">
      {offers.map(({ toolkit, name, says, items, skipped }) => (
        <div key={toolkit} className="folder-offer-block" data-offer={toolkit}>
          <div className="folder-offer-head">
            <h2>
              {name} knows this folder: {says}
            </h2>
            <button
              type="button"
              className="molda-button"
              aria-pressed={!off.includes(toolkit)}
              aria-label={`Take what ${name} offers`}
              disabled={act.busy}
              onClick={() => setOff(off.includes(toolkit) ? off.filter((id) => id !== toolkit) : [...off, toolkit])}
            >
              Take it
            </button>
          </div>
          <ul className="folder-offer-items">
            {items.map(({ id, kindName }) => (
              <li key={id}>
                <span className="num">{id}</span> <span className="item-note">{kindName}</span>
              </li>
            ))}
          </ul>
          {skipped.length > 0 && (
            <>
              <p className="item-note">Not taken:</p>
              <ul className="folder-offer-skipped">
                {skipped.map(({ folder, why }) => (
                  <li key={folder}>
                    <span className="num">{folder}</span>: {why}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ))}
      <p className="item-note">Either way, nothing that is in the folder now is changed.</p>
      <div className="folder-offer-actions">
        <Button variant="accent" disabled={act.busy || taken.length === 0} onClick={() => act.run(() => onTake(taken), undefined, true)}>
          Make them items
        </Button>
        <Button disabled={act.busy} onClick={() => act.run(onLeave, undefined, true)}>
          Open it empty
        </Button>
      </div>
      {act.problem !== null && (
        <p className="item-problem selectable" role="alert">
          {act.problem}
        </p>
      )}
    </section>
  )
}
