// The Export page's table: every item with something to export, how its saved exports stand, and "Make usual".

import { type KeyboardEvent, useEffect, useRef } from 'react'
import type { ExportRow, UsualAnswer, UsualExport } from '../../shared/exports'
import { hint } from '../../shared/keys'
import type { ItemState } from '../../shared/items'
import { rowKey } from './exportKeys'
import { Counts } from './ExportParts'
import { Button } from './kit/Button'
import { ToolkitLogo } from './ToolkitLogo'

export interface ExportTableProps {
  rows: ExportRow[]
  /** The project's items, for their kinds' names and their toolkits' logos. */
  items: ItemState[]
  /** The item under the table. */
  chosen: string | null
  /** What was answered of each item's usual export. */
  usual: Record<string, UsualAnswer>
  busy: string[]
  /** A press on a row: that item is shown under the table. */
  onChoose: (item: string) => void
  /** A row that asks for its usual export is on screen. */
  onSee: (item: string) => void
  onUsual: (item: string, usual: UsualExport) => void
}

/** Calls `onSee` for each row of the body that is on screen, as it comes there and as the rows are told anew. */
function useRowsSeen(rows: ExportRow[], onSee: (item: string) => void) {
  const body = useRef<HTMLTableSectionElement>(null)
  const see = useRef(onSee)
  see.current = onSee
  useEffect(() => {
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) see.current((entry.target as HTMLElement).dataset.item!)
    })
    for (const row of body.current?.querySelectorAll('tr[data-asks]') ?? []) seen.observe(row)
    return () => seen.disconnect()
  }, [rows])
  return body
}

/** The last column of a row. */
function Usual({ row, answer, busy, onUsual, onChoose }: { row: ExportRow; answer: UsualAnswer | undefined; busy: boolean } & Pick<ExportTableProps, 'onUsual' | 'onChoose'>) {
  const usual = answer && answer.build === row.build ? answer.usual : undefined
  if (row.build !== null && usual === undefined) return <span className="export-none">Looking for the usual export</span>
  if (usual) {
    return (
      <div className="export-usual">
        <div className="export-row">
          <Button aria-label={`Make usual: ${usual.name} from ${row.item}`} title={`Make usual (${hint('export.usual')} on the row)`} disabled={busy} onClick={() => onUsual(row.item, usual)}>
            Make usual
          </Button>
          <strong>{usual.name}</strong>
        </div>
        <span className="export-note">{usual.line}</span>
      </div>
    )
  }
  return (
    <div className="export-row">
      <span className="export-none">{row.build === null ? 'Nothing to make yet' : 'No usual export'}</span>
      <Button variant="quiet" onClick={() => onChoose(row.item)}>
        {`Open ${row.item}`}
      </Button>
    </div>
  )
}

export function ExportTable(table: ExportTableProps) {
  const { rows, items, chosen, usual, busy, onChoose, onUsual } = table
  const body = useRowsSeen(rows, table.onSee)
  const keys = (row: ExportRow) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    const key = rowKey(e.nativeEvent)
    if (key === null) return
    e.preventDefault()
    if (key === 'usual') {
      const answer = usual[row.item]
      if (answer?.usual && answer.build === row.build && !busy.includes(row.item)) onUsual(row.item, answer.usual)
      return
    }
    const next = e.currentTarget[key === 'next' ? 'nextElementSibling' : 'previousElementSibling']
    next?.querySelector<HTMLElement>('.export-name')?.focus()
  }
  return (
    <table className="export-table">
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Good build</th>
          <th scope="col">Saved exports</th>
          <th scope="col">Usual export</th>
        </tr>
      </thead>
      <tbody ref={body}>
        {rows.map((row) => {
          const item = items.find((one) => one.id === row.item)
          return (
            <tr
              key={row.item}
              data-item={row.item}
              data-chosen={row.item === chosen || undefined}
              data-asks={row.build !== null || undefined}
              onKeyDown={keys(row)}
              onClick={(e) => {
                // A button of the row does its own.
                if (!(e.target as Element).closest('button')) onChoose(row.item)
              }}
            >
              <th scope="row">
                <button type="button" className="export-name" aria-current={row.item === chosen || undefined} onClick={() => onChoose(row.item)}>
                  {item && <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={24} named />}
                  <span>
                    <span className="export-id num">{row.item}</span>
                    {item && <span className="export-kind">{item.kindName}</span>}
                  </span>
                </button>
              </th>
              <td className="num">{row.build === null ? 'none' : `#${row.build}`}</td>
              <td>
                <Counts saved={row.saved} build={row.build} />
              </td>
              <td>
                <Usual row={row} answer={usual[row.item]} busy={busy.includes(row.item)} onUsual={onUsual} onChoose={onChoose} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
