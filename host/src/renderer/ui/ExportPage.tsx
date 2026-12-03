// The Export page: a table of the items with something to export, under it the chosen item at the page's width, and at
// the foot what holds for the whole project.

import { type KeyboardEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { EXPORT_WORDS, EXPORTS_FOLDER, type ExportItemView, type ExportReport, type ExportRow, type UsualAnswer } from '../../shared/exports'
import type { ItemState } from '../../shared/items'
import { leavesItem } from './exportKeys'
import { type ItemActions, ItemPanel, type ItemUi, UNTOUCHED } from './ExportItem'
import { ExportRunButton } from './ExportRunButton'
import { ExportTable } from './ExportTable'
import { BackToMap } from './ItemPage'
import { Button } from './kit/Button'
import { Pegboard } from './kit/Pegboard'
import { Tag } from './kit/Tag'

export interface ExportPageProps extends Omit<ItemActions, 'onRun'> {
  /** Null until main has told. */
  rows: ExportRow[] | null
  items: ItemState[]
  /** The item under the table; null with no row. */
  chosen: string | null
  /** The chosen item whole; null, or another's, until main has told. */
  detail: ExportItemView | null
  usual: Record<string, UsualAnswer>
  /** Why the last thing asked was not done. */
  problem: string | null
  /** What the last thing asked came to. */
  said: string | null
  /** The items something is being asked of. */
  busy: string[]
  reports: ExportReport[] | null
  /** Whose press the reports are of: an item, or `ALL`. */
  ran: string | null
  /** What `ran` and `busy` say for "Export all". */
  all: string
  onChoose: (item: string) => void
  onSee: (item: string) => void
  /** "Export" of an item, or with null "Export all". */
  onRun: (item: string | null) => void
  onMap: () => void
}

/**
 * The chosen item is brought to the top of the board after a press on its row, which takes the focus there too: at
 * once, and again when it has been told and has its height.
 */
function useBroughtUp(told: string | null) {
  const board = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const wanted = useRef<string | null>(null)
  const [presses, setPresses] = useState(0)
  useEffect(() => {
    const [from, to] = [board.current, panel.current]
    if (!from || !to || wanted.current === null || to.dataset.item !== wanted.current) return
    to.focus({ preventScroll: true })
    from.scrollTop += to.getBoundingClientRect().top - from.getBoundingClientRect().top - 8
    if (told === wanted.current) wanted.current = null
  }, [told, presses])
  const bring = useCallback((item: string): void => {
    wanted.current = item
    setPresses((n) => n + 1)
  }, [])
  return { board, panel, bring }
}

/**
 * What came of "Export all" is said at the page's foot, under the press. From when it arrives the board is held at its
 * end through each draw, since the item above may grow after it (a part opens for a file in the way), until the person
 * scrolls, presses or types, which the returned function is told.
 */
function useShownAtFoot(board: RefObject<HTMLDivElement | null>, reports: ExportReport[] | null) {
  const seen = useRef(reports)
  const held = useRef(false)
  useEffect(() => {
    if (seen.current !== reports) {
      seen.current = reports
      held.current = reports !== null
    }
    if (held.current && board.current) board.current.scrollTop = board.current.scrollHeight
  })
  return useCallback((): void => {
    held.current = false
  }, [])
}

export function ExportPage(page: ExportPageProps) {
  const { rows, items, chosen, problem, said, busy, reports, ran, all, onMap, onShow } = page
  const detail = page.detail && page.detail.item === chosen ? page.detail : null
  const [uis, setUis] = useState<Record<string, ItemUi>>({})
  const { board, panel, bring } = useBroughtUp(detail?.item ?? null)
  const allReports = ran === all ? reports : null
  const letGo = useShownAtFoot(board, allReports)
  const onUi = useCallback(
    (change: (was: ItemUi) => ItemUi): void => {
      if (chosen !== null) setUis((was) => ({ ...was, [chosen]: change(was[chosen] ?? UNTOUCHED) }))
    },
    [chosen]
  )
  const choose = (item: string): void => {
    page.onChoose(item)
    bring(item)
  }
  const leave = (e: KeyboardEvent): void => {
    if (!leavesItem(e.nativeEvent)) return
    e.preventDefault()
    board.current?.querySelector<HTMLElement>(`tr[data-item="${chosen}"] .export-name`)?.focus()
  }
  const saved = rows?.reduce((count, row) => count + row.saved.length, 0) ?? 0
  const mine = ran === chosen ? reports?.filter((one) => one.item === chosen) : undefined
  return (
    <section className="export-page" aria-label="Export">
      <div className="item-page-head">
        <BackToMap onMap={onMap} />
        <h2 className="item-page-title">Export</h2>
      </div>
      <Pegboard className="export-board" ref={board} onWheel={letGo} onPointerDown={letGo} onKeyDown={letGo}>
        {said !== null && (
          <p className="export-said selectable" role="status">
            {said}
          </p>
        )}
        {problem !== null && (
          <p className="export-problem item-problem selectable" role="alert">
            {problem}
          </p>
        )}
        {rows?.length === 0 && <p className="map-empty">No item here has anything to export.</p>}
        {rows && rows.length > 0 && (
          <ExportTable rows={rows} items={items} chosen={chosen} usual={page.usual} busy={busy} onChoose={choose} onSee={page.onSee} onUsual={(item, usual) => page.onMake({ item, export: usual.export, options: usual.options })} />
        )}
        {chosen !== null && (
          // One element for each item, so that the focus given to it stays as it is told.
          <Tag as="section" key={chosen} ref={panel} className="export-item" aria-label={`Exports of ${chosen}`} aria-busy={detail === null} data-item={chosen} tabIndex={-1} onKeyDown={leave}>
            {detail ? (
              <ItemPanel {...page} detail={detail} item={items.find((one) => one.id === chosen)} busy={busy.includes(chosen)} reports={mine?.length ? mine : null} ui={uis[chosen] ?? UNTOUCHED} onUi={onUi} onRun={(item) => page.onRun(item)} />
            ) : (
              <h3 className="num">{chosen}</h3>
            )}
          </Tag>
        )}
        {rows && rows.length > 0 && (
          <section className="export-whole" aria-label="The whole project">
            <p>{`For the whole project, Make writes a set under .molda/, hidden: ${EXPORT_WORDS.rule}`}</p>
            <p>{`Saved exports are written to ${EXPORTS_FOLDER}/<item>/ under the same names each time, and a file MOLDA did not write is never written over unasked.`}</p>
            <div className="export-row">
              {rows.some((row) => row.saved.some((one) => one.written)) && (
                <Button variant="quiet" aria-label={`Show in folder: the project's ${EXPORTS_FOLDER}/`} onClick={() => onShow({ item: null })}>
                  Show in folder
                </Button>
              )}
              <ExportRunButton item={null} count={saved} quiet busy={busy.includes(all)} reports={allReports} onRun={() => page.onRun(null)} onClose={page.onCloseReports} />
            </div>
          </section>
        )}
      </Pegboard>
    </section>
  )
}
