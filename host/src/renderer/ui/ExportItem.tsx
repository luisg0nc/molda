// The item under the Export page's table, at the page's width: one export of it at a time to make or to save, and under
// that, folded, what to make it with, what is saved of the item and the sets there are.

import { type FormEvent, useEffect } from 'react'
import type { ExportAsk } from '../../shared/bridge/exports'
import { EXPORT_WORDS, type ExportField, type ExportItemView, type ExportOffered, type ExportReport, savedState, type SavedPieces, type SavedView, type SetView, standOf } from '../../shared/exports'
import type { ItemState } from '../../shared/items'
import { Counts, Fold, More, Names } from './ExportParts'
import { ExportRunButton } from './ExportRunButton'
import { optionWords, Saved, type SavedActions } from './ExportSaved'
import { Button } from './kit/Button'
import { Chip } from './kit/Chip'
import { ToolkitLogo } from './ToolkitLogo'

/** Past so many characters, what a set's toolkit said of it is folded away. */
const VERDICT_SAID = 110

/** What the fields hold: a number's as it is typed. */
export type Values = Record<string, string | number | boolean>

export interface Asked {
  options: Record<string, unknown>
  /** What a saved export holds. */
  pieces: SavedPieces
  /** What "Make" asks for; undefined for an export with no pieces. */
  made: string[] | undefined
}

/** What the fields and the ticks come to. */
export function askOf(offered: ExportOffered, values: Values, unticked: ReadonlySet<string>): Asked {
  const options = Object.fromEntries(
    offered.fields.map((field) => {
      const value = values[field.name] ?? field.default
      if (field.type !== 'number') return [field.name, value]
      return [field.name, value === '' ? field.default : Number(value)]
    })
  )
  const ticked = offered.pieces?.map((one) => one.id).filter((id) => !unticked.has(id))
  return { options, pieces: ticked === undefined || ticked.length === offered.pieces!.length ? 'all' : ticked, made: ticked }
}

const sameOptions = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => Object.keys({ ...a, ...b }).every((key) => a[key] === b[key])

/** What the toolkit suggests saving, until it is saved; null for nothing. */
export function suggested(offered: ExportOffered, saved: SavedView[]): Record<string, unknown> | null {
  const options = offered.advice?.suggest
  if (!options) return null
  return saved.some((one) => one.export === offered.id && one.pieces === 'all' && sameOptions(one.options, options)) ? null : options
}

export interface Typed {
  values: Values
  unticked: ReadonlySet<string>
}

export type FoldId = 'shape' | 'saved' | 'sets'

/** What the person did to an item while the page is up: the export on show, what its fields hold, and what is open. */
export interface ItemUi {
  picked?: string
  typed: Record<string, Typed>
  folds: Partial<Record<FoldId, boolean>>
}

export const UNTOUCHED: ItemUi = { typed: {}, folds: {} }

export interface ItemActions extends SavedActions {
  onMake: (ask: ExportAsk & { pieces?: string[] }) => void
  onSave: (ask: ExportAsk & { pieces: SavedPieces }) => void
  onRun: (item: string) => void
  onKeep: (setId: string, kept: boolean) => void
  onRemove: (setId: string) => void
  onCloseReports: () => void
}

export interface ItemPanelProps extends ItemActions {
  detail: ExportItemView
  /** The item as the project lists it, for its kind's name and its toolkit's logo. */
  item: ItemState | undefined
  busy: boolean
  /** What the last press of this item's "Export" came to. */
  reports: ExportReport[] | null
  ui: ItemUi
  onUi: (change: (was: ItemUi) => ItemUi) => void
}

function OptionField({ field, value, onChange }: { field: ExportField; value: Values[string]; onChange: (value: Values[string]) => void }) {
  if (field.type === 'boolean') {
    return (
      <label className="export-toggle">
        <input type="checkbox" role="switch" checked={value === true} onChange={(e) => onChange(e.currentTarget.checked)} />
        <span>{field.label}</span>
      </label>
    )
  }
  return (
    <label className="molda-field-label">
      <span>{field.label}</span>
      {field.type === 'enum' ? (
        <select className="molda-field" value={String(value)} onChange={(e) => onChange(e.currentTarget.value)}>
          {field.values!.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      ) : (
        <input className="molda-field" type="number" min={field.min} max={field.max} step={field.integer ? 1 : 'any'} value={String(value)} onChange={(e) => onChange(e.currentTarget.value)} />
      )}
    </label>
  )
}

/** One export of the item: what it is, "Make" for one set, "Save export", and what to make it with. */
function Offered({ offered, busy, ...panel }: ItemPanelProps & { offered: ExportOffered }) {
  const { detail, ui, onUi } = panel
  const { values, unticked } = ui.typed[offered.id] ?? { values: {}, unticked: new Set<string>() }
  const type = (change: Partial<Typed>): void => onUi((was) => ({ ...was, typed: { ...was.typed, [offered.id]: { values, unticked, ...change } } }))
  const open = (fold: FoldId): void => onUi((was) => ({ ...was, folds: { ...was.folds, [fold]: true } }))
  const ask = askOf(offered, values, unticked)
  const of: Pick<ExportAsk, 'item' | 'export'> = { item: detail.item, export: offered.id }
  const none = ask.made?.length === 0
  const off = detail.build === null || busy || none || offered.problem !== null
  const suggestion = suggested(offered, detail.saved)
  const save = (options: Record<string, unknown>, pieces: SavedPieces): void => {
    open('saved')
    panel.onSave({ ...of, options, pieces })
  }
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (off) return
    open('sets')
    panel.onMake({ ...of, options: ask.options, ...(ask.made ? { pieces: ask.made } : {}) })
  }
  const all = offered.pieces?.length ?? 0
  const sum = [optionWords(ask.options, offered), ask.made ? (ask.made.length === all ? `all ${all} pieces` : `${ask.made.length} of ${all} pieces`) : ''].filter(Boolean).join(', ')
  return (
    <form className="export-offered" data-export={offered.id} onSubmit={submit}>
      {detail.exports.length === 1 && <h4>{offered.name}</h4>}
      <p className="export-line">{offered.line}</p>
      {offered.advice && (
        <div className="export-row">
          <p className="export-advice">{offered.advice.line}</p>
          {suggestion && (
            <Button aria-label={`Save this export: ${offered.name} of ${detail.item}`} disabled={busy} onClick={() => save(suggestion, 'all')}>
              Save this export
            </Button>
          )}
        </div>
      )}
      {offered.problem !== null && (
        <p className="item-problem selectable" role="alert">
          {offered.problem}
        </p>
      )}
      {detail.build !== null && <p className="export-writes">{`Make writes one set of #${detail.build} under .molda/${detail.toolkit}/exports/${detail.item}/`}</p>}
      <div className="export-actions">
        <Button type="submit" variant="ink" disabled={off} aria-label={`Make ${offered.name} from ${detail.item}`}>
          Make
        </Button>
        <Button disabled={off} aria-label={`Save export ${offered.name} of ${detail.item}`} onClick={() => save(ask.options, ask.pieces)}>
          Save export
        </Button>
      </div>
      {offered.fields.length === 0 && !offered.pieces?.length ? (
        <p className="export-note">No options and no pieces to choose.</p>
      ) : (
        <Fold id="shape" name="Options and pieces" sum={sum} open={ui.folds.shape ?? false} onToggle={(shape) => onUi((was) => ({ ...was, folds: { ...was.folds, shape } }))}>
          {offered.fields.length > 0 && (
            <div className="export-fields">
              {offered.fields.map((field) => (
                <OptionField key={field.name} field={field} value={values[field.name] ?? field.default} onChange={(value) => type({ values: { ...values, [field.name]: value } })} />
              ))}
            </div>
          )}
          {offered.pieces && offered.pieces.length > 0 && (
            <fieldset className="export-pieces">
              <legend>{`Pieces: ${ask.made!.length} of ${all}`}</legend>
              <div className="export-row">
                <Button variant="quiet" aria-label="Tick all pieces" onClick={() => type({ unticked: new Set() })}>
                  All
                </Button>
                <Button variant="quiet" aria-label="Tick no piece" onClick={() => type({ unticked: new Set(offered.pieces!.map((one) => one.id)) })}>
                  None
                </Button>
              </div>
              <div className="export-ticks">
                {offered.pieces.map((piece) => (
                  <label key={piece.id} className="export-tick">
                    <input
                      type="checkbox"
                      checked={!unticked.has(piece.id)}
                      onChange={(e) => {
                        const next = new Set(unticked)
                        if (e.currentTarget.checked) next.delete(piece.id)
                        else next.add(piece.id)
                        type({ unticked: next })
                      }}
                    />
                    <span>{piece.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </Fold>
      )}
    </form>
  )
}

function ASet({ set, offered, onKeep, onRemove, onShow }: Pick<ItemActions, 'onKeep' | 'onRemove' | 'onShow'> & { set: SetView; offered: ExportOffered | undefined }) {
  const named = `${set.name} of #${set.build}`
  const options = optionWords(set.options, offered)
  const pieces = set.pieces.length ? `Pieces: ${set.pieces.join(', ')}` : ''
  const made = [options, pieces].filter(Boolean).join('. ')
  return (
    <li className="export-set">
      <div className="export-row">
        <strong>{`#${set.build} · ${set.name}`}</strong>
        <span className="spacer" />
        <Button variant="quiet" aria-label={`Show in folder: ${named}`} disabled={set.gone || set.running} onClick={() => onShow({ set: set.id })}>
          Show in folder
        </Button>
        <Button className="export-pressed" aria-label={`Keep ${named}`} aria-pressed={set.kept} onClick={() => onKeep(set.id, !set.kept)}>
          Keep
        </Button>
        <Button variant="quiet" aria-label={`Remove ${named}`} disabled={set.running} onClick={() => onRemove(set.id)}>
          Remove
        </Button>
      </div>
      {made.length > VERDICT_SAID ? (
        <More says={`${made.slice(0, 70)}…`}>
          <p className="export-line">{made}</p>
        </More>
      ) : (
        made && <p className="export-line">{made}</p>
      )}
      {set.files.length > 0 && <Names names={set.files} many={`${set.files.length} files`} />}
      {set.verdict.length > VERDICT_SAID ? (
        <More says={`${set.verdict.slice(0, 70)}…`}>
          <p className="export-line selectable">{set.verdict}</p>
        </More>
      ) : (
        <p className="export-line">{set.verdict}</p>
      )}
      {set.kept && <p className="export-note">{EXPORT_WORDS.kept}</p>}
      {set.gone && <p className="export-note">Its folder is gone. It goes when the next set is made.</p>}
    </li>
  )
}

export function ItemPanel(panel: ItemPanelProps) {
  const { detail, item, busy, reports, ui, onUi } = panel
  const shown = detail.exports.find((one) => one.id === ui.picked) ?? detail.exports.find((one) => one.id === detail.first) ?? detail.exports[0]
  const wants = detail.saved.some((one) => ['file', 'refused'].includes(savedState(standOf(one), detail.build)))
  // Opened for something that wants the person, it stays open once that is settled.
  useEffect(() => {
    if (wants && ui.folds.saved === undefined) onUi((was) => ({ ...was, folds: { ...was.folds, saved: true } }))
  }, [wants, ui.folds.saved, onUi])
  const fold = (id: FoldId) => (open: boolean) => onUi((was) => ({ ...was, folds: { ...was.folds, [id]: open } }))
  const kept = detail.sets.filter((one) => one.kept).length
  const exportOf = (id: string): ExportOffered | undefined => detail.exports.find((one) => one.id === id)
  return (
    <>
      <div className="export-row export-title">
        {item && <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={24} named />}
        <h3 className="num">{detail.item}</h3>
        {item && <Chip>{item.kindName}</Chip>}
        <p className="export-line">{detail.build === null ? 'No good build yet: nothing can be exported.' : `Newest good build: #${detail.build}`}</p>
        <span className="spacer" />
        <ExportRunButton item={detail.item} counted count={detail.saved.length} busy={busy} reports={reports} onRun={() => panel.onRun(detail.item)} onClose={panel.onCloseReports} />
      </div>
      {detail.exports.length > 1 && (
        <div className="export-picks" role="group" aria-label="Export">
          {detail.exports.map((one) => (
            <Button key={one.id} className="export-pick" aria-pressed={one === shown} onClick={() => onUi((was) => ({ ...was, picked: one.id }))}>
              {one.name}
            </Button>
          ))}
        </div>
      )}
      {shown && <Offered key={shown.id} {...panel} offered={shown} />}
      <Fold id="saved" name={`Saved exports (${detail.saved.length})`} sum={<Counts saved={detail.saved.map(standOf)} build={detail.build} />} open={ui.folds.saved ?? wants} onToggle={fold('saved')}>
        {detail.saved.length === 0 ? (
          <p className="export-note">Nothing is saved of this item.</p>
        ) : (
          <ul className="export-list" aria-label={`Saved exports of ${detail.item}`}>
            {detail.saved.map((saved) => (
              <Saved key={saved.id} {...panel} saved={saved} offered={exportOf(saved.export)} build={detail.build} />
            ))}
          </ul>
        )}
      </Fold>
      <Fold id="sets" name={`Sets (${detail.sets.length})`} sum={detail.sets.length ? `newest #${Math.max(...detail.sets.map((one) => one.build))}, ${kept} kept` : 'none'} open={ui.folds.sets ?? false} onToggle={fold('sets')}>
        {detail.sets.length === 0 ? (
          <p className="export-note">No set yet.</p>
        ) : (
          <ul className="export-list" aria-label={`Sets of ${detail.item}`}>
            {detail.sets.map((set) => (
              <ASet key={set.id} set={set} offered={exportOf(set.export)} onKeep={panel.onKeep} onRemove={panel.onRemove} onShow={panel.onShow} />
            ))}
          </ul>
        )}
      </Fold>
    </>
  )
}
