// The app's own panel in the left column of an item's page and of the Assembly: the tree of what the scene there has
// read (`PartsTree.tsx`). It is named 'Parts' on an item's page and 'Items' in the Assembly, is first in its column and
// folds as a toolkit's panel does, by a key no toolkit's panel can have.

import type { SceneControls } from '@molda/sdk'
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { ITEMS_FOLD_KEY, partsFoldKey } from '../../shared/columns'
import type { ItemState } from '../../shared/items'
import { sceneControls } from '../scene/controls'
import { columnActions, columnsStore } from '../state/columns'
import { sceneParts } from '../state/sceneParts'
import { selectionActions, selectionStore } from '../state/selection'
import { useStore } from '../state/store'
import { PanelTag } from './PanelTag'
import { type Assembly, PartsTree } from './PartsTree'
import { foldsParts } from './viewKeys'

/**
 * Whether an item's scene has something for the tree to say: a part it has read that is listed (what is covered is not
 * drawn, so it has no row), or that it is on an alternate.
 */
export function useHasParts(scene: string): boolean {
  const read = (): boolean => {
    const said = sceneParts.of(scene)
    return said !== null && (said.alternate !== undefined || said.parts.some((part) => !part.covered))
  }
  return useSyncExternalStore(sceneParts.subscribe, read, read)
}

/** The scene controls of the project's items that have any, as they change. */
function useControls(projectId: string): Record<string, SceneControls> {
  const [controls, setControls] = useState(() => sceneControls.of(projectId))
  useEffect(() => {
    const read = (): void => setControls(sceneControls.of(projectId))
    // One may have changed since the first drawing.
    read()
    return sceneControls.subscribe(read)
  }, [projectId])
  return controls
}

const NO_PARTS: never[] = []

/** The tree of a scene, which is `assembly`'s or an item's, with what a press in it does. */
function SceneTree({ scene, assembly }: { scene: string; assembly?: Assembly }) {
  const projectId = useStore((s) => s.project?.id ?? '')
  const readParts = () => sceneParts.of(scene)?.parts ?? NO_PARTS
  const parts = useSyncExternalStore(sceneParts.subscribe, readParts, readParts)
  const readAlternate = () => sceneParts.of(scene)?.alternate
  const alternate = useSyncExternalStore(sceneParts.subscribe, readAlternate, readAlternate)
  const controls = useControls(projectId)
  const readSelection = () => selectionStore.getState().selection.refs
  const selected = useSyncExternalStore(selectionStore.subscribe, readSelection, readSelection)
  return (
    <PartsTree
      projectId={projectId}
      scene={scene}
      assembly={assembly}
      alternate={alternate}
      parts={parts}
      controls={controls}
      selected={selected}
      onHidden={(next) => {
        for (const [itemId, hidden] of Object.entries(next)) sceneControls.set(projectId, itemId, { hidden })
      }}
      onSelect={({ ref, item, build }) => {
        void selectionActions.set([ref], 'scene', build === undefined ? undefined : { [item]: build }).then((result) => {
          if (!result.ok) console.warn(`The row selected nothing: ${result.problem}`)
        })
      }}
      onFrame={(ref) => sceneParts.of(scene)?.frame(ref)}
    />
  )
}

/** The app's own panel, which its key folds and opens while it is there. */
function TreePanel(props: { foldKey: string; id: string; name: string; children: ReactNode }) {
  const { foldKey } = props
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      if (!foldsParts(e)) return
      e.preventDefault()
      columnActions.fold(foldKey, !columnsStore.getState().foldedPanels.includes(foldKey))
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [foldKey])
  return <PanelTag {...props} shortcut="view.parts" />
}

export function ItemParts({ item }: { item: ItemState }) {
  return (
    <TreePanel foldKey={partsFoldKey(item)} id=":parts" name="Parts">
      <SceneTree scene={item.id} />
    </TreePanel>
  )
}

export function AssemblyItems({ assembly }: { assembly: Assembly }) {
  return (
    <TreePanel foldKey={ITEMS_FOLD_KEY} id=":items" name="Items">
      <SceneTree scene="assembly" assembly={assembly} />
    </TreePanel>
  )
}
