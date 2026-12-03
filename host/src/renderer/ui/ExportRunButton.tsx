// "Export" and "Export all": the button that runs what is saved, which the Export page, the Map and an item's page each
// have, with what came of the last press.

import type { ExportReport } from '../../shared/exports'
import { Button } from './kit/Button'

export interface ExportRunButtonProps {
  /** The item whose saved exports it runs; null for all of them. */
  item: string | null
  /** How many it will run. */
  count: number
  /** An item's "Export" says how many it will run, as "Export all" does. */
  counted?: boolean
  /** A press among quiet words, with no frame. */
  quiet?: boolean
  busy: boolean
  reports: ExportReport[] | null
  onRun: () => void
  onClose: () => void
}

/** What is saved, run again with nothing to choose, and what came of each. */
export function ExportRunButton({ item, count, counted = false, quiet = false, busy, reports, onRun, onClose }: ExportRunButtonProps) {
  if (count === 0 && !reports) return null
  const makes = `${count} saved ${count === 1 ? 'export' : 'exports'}`
  return (
    <div className="export-run">
      {count > 0 && (
        <Button variant={quiet ? 'quiet' : 'ink'} disabled={busy} title={item === null ? `Run all ${makes}` : `Run the ${makes} of ${item}`} onClick={onRun}>
          {item === null ? `Export all (${count})` : counted ? `Export (${count})` : 'Export'}
        </Button>
      )}
      {reports && (
        <div className="export-reports" role="status">
          <ul className="selectable">
            {reports.map((one) => (
              <li key={one.saved} data-ok={one.ok}>
                <strong>{`${one.item}, ${one.name}:`}</strong> {one.brief ?? one.words}
              </li>
            ))}
          </ul>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </div>
  )
}
