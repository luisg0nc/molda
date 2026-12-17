// The Assembly: the placed items of the project in one scene, each at its place. Those that are not placed yet are
// listed over it, each with a Place button. In the tree beside it (`PartsTree.tsx`, in the left column) each placed
// item has a switch, which draws it or leaves it out, and one that draws it alone. Those that stand on another are
// listed under that one, their switch off until the person turns it on: they have no place of their own to be moved to.
// The bar's Explode moves the items out from the middle of those, or along one axis, for the run
// (`state/assemblyExplode.ts`): the scene draws them moved, and the rest reads where they stand.

import { useMemo, useSyncExternalStore } from 'react'
import type { ItemState } from '../../shared/items'
import { assemblyEmptyLine, assemblyOf, switchedOffBy } from '../../shared/place'
import { assemblyExplode, explodeMoves } from '../state/assemblyExplode'
import { assemblySwitches } from '../state/assemblySwitches'
import { useDisplay } from '../state/display'
import { onlyShown } from '../state/onlyShown'
import { ghostItems } from './ghosts'
import type { Builds } from '../state/builds'
import { itemInHand } from '../state/sceneTools'
import { selectionStore } from '../state/selection'
import { store } from '../state/store'
import { BackToMap, SizedPanels } from './ItemPage'
import { Button } from './kit/Button'
import { Chip } from './kit/Chip'
import { AssemblyItems } from './PartsPanel'
import { inAssembly } from './PartsTree'
import { SceneToolBar, SceneToolCards } from './SceneToolBar'
import { SceneView } from './SceneView'
import { ViewStage } from './ViewBar'

export { assemblyOf }

/** Whether an item has something to draw, as far as the window knows: one whose kind builds, by its builds. */
const isBuilt = ({ id, state, drawsNothing }: ItemState, builds: Builds): boolean => {
  const build = Object.hasOwn(builds, id) ? builds[id] : undefined
  return state === 'ready' && !drawsNothing && (!build || (build.good !== undefined && !build.empty))
}

export interface AssemblyPageProps {
  items: ItemState[]
  /** Of the items that are built. */
  builds: Builds
  /** Why the last one was not placed. */
  problem?: string | null
  onPlace: (itemId: string) => void
  onMap: () => void
}

export function AssemblyPage({ items, builds, problem, onPlace, onMap }: AssemblyPageProps) {
  const projectId = store.getState().project?.id ?? ''
  const read = (): ReadonlyMap<string, boolean> => assemblySwitches.of(projectId)
  const switched = useSyncExternalStore(assemblySwitches.subscribe, read, read)
  const readExplode = (): ReturnType<typeof assemblyExplode.of> => assemblyExplode.of(projectId)
  const explode = useSyncExternalStore(assemblyExplode.subscribe, readExplode, readExplode)
  // The same lists until the items or the switches are others, so that the scene's content is not asked for at every drawing.
  // The scene is given where the items stand, and draws each as far from there as Explode moves it.
  const { placed, unplaced } = useMemo(() => assemblyOf(items, switched), [items, switched])
  const itemMoves = useMemo(() => explodeMoves(items, explode), [items, explode])
  const assembly = useMemo(() => ({ items, switched }), [items, switched])
  // The floor stands under what the Assembly draws as the person switched it, and what it drew before "Only", where it
  // all stands before Explode: so that neither moves it.
  const readBefore = () => onlyShown.before(projectId)?.switches ?? null
  const before = useSyncExternalStore(onlyShown.subscribe, readBefore, readBefore)
  const floorItems = useMemo(() => {
    const under = new Map<string, ItemState>()
    for (const one of [switched, ...(before ? [before] : [])]) for (const item of assemblyOf(items, one).placed) under.set(item.id, item)
    return [...under.values()].map(({ id, frame }) => ({ id, frame: frame! }))
  }, [items, switched, before])
  // What "Only" switched off here is drawn as ghosts, where Explode puts it as it puts the rest (a ghost has its item's
  // id, so its move): only while the Display card says so, and only of an Only pressed in the Assembly.
  const { others } = useDisplay()
  const readOnly = () => onlyShown.of(projectId)?.scene ?? null
  const onlyIn = useSyncExternalStore(onlyShown.subscribe, readOnly, readOnly)
  const ghosts = useMemo(
    () => (before && others === 'ghosts' && onlyIn === 'assembly' ? ghostItems(items, before, switched) : []),
    [items, before, switched, others, onlyIn]
  )
  const readSelection = () => selectionStore.getState().selection.refs
  const selected = itemInHand('assembly', null, useSyncExternalStore(selectionStore.subscribe, readSelection, readSelection))
  /** The one selected item, whose toolkit's tools the bar has. */
  const chosen = placed.find((item) => item.id === selected) ?? null
  const empty =
    placed.length === 0 && items.some((item) => switchedOffBy(item, switched))
      ? 'Every placed item is switched off.'
      : placed.length === 0 && items.some((item) => item.frame && item.reference && !item.placedWith)
        ? 'Only references are placed, and they begin switched off.'
      : assemblyEmptyLine(
          placed.length,
          items.some((item) => isBuilt(item, builds))
        )
  return (
    <section className="item-page" aria-label="Assembly">
      <div className="item-page-head">
        <BackToMap onMap={onMap} />
        <h2 className="item-page-title">Assembly</h2>
      </div>
      {unplaced.length > 0 && (
        <section className="unplaced" aria-label="Not placed yet">
          <h3 className="unplaced-name">Not placed yet</h3>
          <ul className="unplaced-list">
            {unplaced.map(({ id, kindName }) => (
              <li key={id} className="unplaced-item" data-item={id}>
                <span className="num">{id}</span> <Chip>{kindName}</Chip>{' '}
                <Button aria-label={`Place ${id}`} onClick={() => onPlace(id)}>
                  Place
                </Button>
              </li>
            ))}
          </ul>
          {problem != null && (
            <p className="item-problem selectable" role="alert">
              {problem}
            </p>
          )}
        </section>
      )}
      {/* With nothing drawn the view stays while there are rows in the tree beside it, which is how an item is drawn again. */}
      {empty === null || inAssembly(items).length > 0 ? (
        <div className="item-page-body">
          {inAssembly(items).length > 0 && <SizedPanels parts={<AssemblyItems assembly={assembly} />} />}
          <ViewStage
            tools={{ projectId, scene: 'assembly' }}
            toolkitTools={<SceneToolBar of="assembly" item={chosen} />}
            cards={<SceneToolCards of="assembly" item={chosen} />}
          >
            <div className="item-view item-scene">
              <SceneView label="assembly" of="assembly" items={placed} itemMoves={itemMoves} note={empty ?? undefined} floorItems={floorItems} ghosts={ghosts} tools />
            </div>
          </ViewStage>
        </div>
      ) : (
        <p className="item-view item-note">{empty}</p>
      )}
    </section>
  )
}
