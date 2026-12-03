// One saved export of the item under the Export page's table: how it stands, what it holds, where its files are, and
// the files that stand in its way.

import { useState } from 'react'
import type { ExportShow } from '../../shared/bridge/exports'
import { EXPORTS_FOLDER, type ExportOffered, type FileOffer, inTheWayWords, savedState, type SavedView, standOf, STATE_WORDS } from '../../shared/exports'
import { Confirm } from './Confirm'
import { Lamp, More, Names } from './ExportParts'
import { Button } from './kit/Button'
import { Chip } from './kit/Chip'

/** Past so many pieces, a saved export's are folded away. */
const PIECES_SAID = 6

/** The options of a saved export or a set as they read: by their labels while the export is offered. */
export function optionWords(options: Record<string, unknown>, offered: ExportOffered | undefined): string {
  return Object.entries(options)
    .map(([name, value]) => `${offered?.fields.find((field) => field.name === name)?.label ?? name}: ${value === true ? 'yes' : value === false ? 'no' : String(value)}`)
    .join(', ')
}

export interface SavedActions {
  onUnsave: (savedId: string) => void
  onKeepUpToDate: (savedId: string, on: boolean) => void
  onReplace: (savedId: string, offer: FileOffer) => void
  onReplaceAll: (savedId: string, files: Array<{ name: string; seen: string }>) => void
  onRemoveFile: (savedId: string, offer: FileOffer) => void
  onShow: (what: ExportShow) => void
}

function Offer({ saved, offer, onReplace, onRemoveFile }: Pick<SavedActions, 'onReplace' | 'onRemoveFile'> & { saved: SavedView; offer: FileOffer }) {
  return (
    <li className="export-offer">
      {/* Of a file in the way, what is said of them all is over the list, once. */}
      <span className={offer.why === 'foreign' ? 'export-offer-file num selectable' : 'export-offer-file selectable'}>{offer.why === 'foreign' ? offer.name : offer.says}</span>
      {offer.why === 'foreign' && (
        <Button aria-label={`Replace it: ${offer.file}`} disabled={saved.running} onClick={() => onReplace(saved.id, offer)}>
          Replace it
        </Button>
      )}
      <Button aria-label={`Remove it: ${offer.file}`} disabled={saved.running} onClick={() => onRemoveFile(saved.id, offer)}>
        Remove it
      </Button>
    </li>
  )
}

/** "Replace all": one press and one question, which lists every file it would write over. */
function ReplaceAll({ saved, foreign, onReplaceAll }: Pick<SavedActions, 'onReplaceAll'> & { saved: SavedView; foreign: FileOffer[] }) {
  /** The files as they were listed when the question came: the yes is to those. */
  const [asked, setAsked] = useState<FileOffer[] | null>(null)
  return (
    <>
      <Button className="export-replace-all" aria-label={`Replace all (${foreign.length}): ${saved.id}`} disabled={saved.running} onClick={() => setAsked(foreign)}>
        {`Replace all (${foreign.length})`}
      </Button>
      {asked && (
        <Confirm
          label={`Replace ${asked.length} files?`}
          accept="Replace all"
          cancel="Keep them"
          onCancel={() => setAsked(null)}
          onAccept={() => {
            setAsked(null)
            onReplaceAll(
              saved.id,
              asked.map(({ name, seen }) => ({ name, seen }))
            )
          }}
        >
          <span className="confirm-line">{`${saved.id} writes over these files with what it exports. What is in them now is lost.`}</span>
          <span className="export-asked num selectable">
            {asked.map((offer) => (
              <span key={offer.name} className="confirm-line">
                {offer.file}
              </span>
            ))}
          </span>
        </Confirm>
      )}
    </>
  )
}

export function Saved({ saved, offered, build, ...actions }: SavedActions & { saved: SavedView; offered: ExportOffered | undefined; build: number | null }) {
  const options = optionWords(saved.options, offered)
  const pieces = saved.pieces === 'all' ? null : saved.pieces
  const folder = `${EXPORTS_FOLDER}/${saved.item}/`
  const state = savedState(standOf(saved), build)
  const foreign = saved.offers.filter((one) => one.why === 'foreign')
  const problem = saved.problem !== null && foreign.length > 1 ? inTheWayWords(saved.item, foreign.length) : saved.problem
  return (
    <li className="export-saved" data-saved={saved.id}>
      <div className="export-row">
        <strong>{`${saved.id} · ${saved.name}`}</strong>
        <Chip className="num">{saved.from}</Chip>
        <Lamp state={state}>{STATE_WORDS[state]}</Lamp>
        <span className="spacer" />
        <Button className="export-pressed" aria-label={`Keep ${saved.id} up to date`} aria-pressed={saved.keepUpToDate} onClick={() => actions.onKeepUpToDate(saved.id, !saved.keepUpToDate)}>
          Keep up to date
        </Button>
        <Button variant="quiet" aria-label={`Forget ${saved.id}`} title="Forget this saved export. Its files stay" disabled={saved.running} onClick={() => actions.onUnsave(saved.id)}>
          Forget
        </Button>
      </div>
      {options && <p className="export-line">{options}</p>}
      {pieces === null && offered?.pieces && <p className="export-line">All pieces</p>}
      {pieces !== null && pieces.length <= PIECES_SAID && <p className="export-line">{`Pieces: ${pieces.join(', ')}`}</p>}
      {pieces !== null && pieces.length > PIECES_SAID && <Names names={pieces} many={`${pieces.length} pieces`} />}
      {saved.files.length > 0 && (
        <div className="export-row">
          <div className="export-held">
            <Names names={saved.files} prefix={folder} many={`${saved.files.length} files in ${folder}`} />
          </div>
          <Button variant="quiet" aria-label={`Show in folder: ${folder}`} onClick={() => actions.onShow({ item: saved.item })}>
            Show in folder
          </Button>
        </div>
      )}
      {saved.notes.map((note) =>
        note.of ? (
          <More key={note.says} says={note.says}>
            <ul className="export-names">
              {note.of.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </More>
        ) : (
          <p key={note.says} className="export-note">
            {note.says}
          </p>
        )
      )}
      {problem !== null && (
        <p className="item-problem selectable" role="alert">
          {problem}
        </p>
      )}
      {foreign.length > 1 && (
        <div className="export-row">
          <ReplaceAll saved={saved} foreign={foreign} onReplaceAll={actions.onReplaceAll} />
        </div>
      )}
      {saved.offers.length > 0 && (
        <ul className="export-offers">
          {saved.offers.map((offer) => (
            <Offer key={offer.name} saved={saved} offer={offer} onReplace={actions.onReplace} onRemoveFile={actions.onRemoveFile} />
          ))}
        </ul>
      )}
    </li>
  )
}
