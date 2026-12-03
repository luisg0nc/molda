// The Export page and the buttons that run what is saved, as the open project has them (`state/exports.ts`).

import { useCallback, useEffect } from 'react'
import { ALL, connectExportItem, connectExportPage, exportActions, useExports } from '../state/exports'
import { useItems } from '../state/items'
import { ExportPage } from './ExportPage'
import { ExportRunButton } from './ExportRunButton'

export function ExportScreen({ projectId, onMap }: { projectId: string; onMap: () => void }) {
  const state = useExports((s) => s)
  const items = useItems((s) => s.list)
  // The item they chose while it is listed, else the first.
  const chosen = state.rows?.find((row) => row.item === state.chosen)?.item ?? state.rows?.[0]?.item ?? null
  useEffect(() => connectExportPage(projectId), [projectId])
  useEffect(() => (chosen === null ? undefined : connectExportItem(projectId, chosen)), [projectId, chosen])
  const see = useCallback((item: string) => exportActions.seeUsual(projectId, item), [projectId])
  return (
    <ExportPage
      rows={state.rows}
      items={items ?? []}
      chosen={chosen}
      detail={state.detail}
      usual={state.usual}
      problem={state.problem}
      said={state.said}
      busy={state.busy}
      reports={state.reports}
      ran={state.ran}
      all={ALL}
      onChoose={exportActions.choose}
      onSee={see}
      onMake={(ask) => void exportActions.make(projectId, ask)}
      onSave={(ask) => void exportActions.save(projectId, ask)}
      onUnsave={(savedId) => void exportActions.unsave(projectId, savedId)}
      onKeepUpToDate={(savedId, on) => void exportActions.keepUpToDate(projectId, savedId, on)}
      onRun={(item) => void exportActions.run(projectId, item)}
      onReplace={(savedId, offer) => void exportActions.replace(projectId, savedId, offer.name, offer.seen)}
      onReplaceAll={(savedId, files) => void exportActions.replaceAll(projectId, savedId, files)}
      onRemoveFile={(savedId, offer) => void exportActions.removeFile(projectId, savedId, offer.name, offer.seen)}
      onKeep={(setId, kept) => void exportActions.keep(projectId, setId, kept)}
      onRemove={(setId) => void exportActions.remove(projectId, setId)}
      onShow={(what) => void exportActions.show(projectId, what)}
      onMap={onMap}
      onCloseReports={exportActions.closeReports}
    />
  )
}

/** "Export" of an item, or with null "Export all": there while something is saved, with what came of the last press. */
export function ExportRun({ projectId, item }: { projectId: string; item: string | null }) {
  const count = useExports((s) => s.saved.filter((one) => item === null || one.item === item).length)
  const busy = useExports((s) => s.busy.includes(item ?? ALL))
  const reports = useExports((s) => s.reports)
  const problem = useExports((s) => s.problem)
  const mine = reports?.filter((one) => item === null || one.item === item)
  return (
    <>
      <ExportRunButton item={item} count={count} busy={busy} reports={mine?.length ? mine : null} onRun={() => void exportActions.run(projectId, item)} onClose={exportActions.closeReports} />
      {count > 0 && problem !== null && (
        <p className="item-problem selectable" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}
