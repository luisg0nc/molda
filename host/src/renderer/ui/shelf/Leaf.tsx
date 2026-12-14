// The leaf: a chosen entry as one page. A head that stays while the words scroll (its mark, name, version, id and whose it
// is), a row of what the person can do with it, then the body: its picture where its toolkit made one, its words, and
// where it is used. The Shelf room's pane is a leaf, and so is what stands beside the drawer over a project.

import type { ReactNode } from 'react'
import type { LibraryRow, LibrarySection } from '../../../shared/library'
import type { ShelfRow, ShelfUses } from '../../../shared/shelf'
import { shownWords } from '../../state/home'
import { useLibraryPreview } from '../../state/libraryPreview'
import type { Picture } from '../../state/previews'
import { useShelfPreview } from '../../state/shelfPreview'
import { Chip } from '../kit/Chip'
import { ToolkitLogo } from '../ToolkitLogo'
import { type How, LibraryHow } from './libraries'
import type { Face } from './pictures'
import { EntryWords, UsedIn } from './words'

export function Leaf({ id, name, version, owner, picture, face, toolkitName, actions, onFold, children }: {
  id: string
  name: string
  version?: number
  /** Whose it is, in words: "<kind> of <toolkit>". */
  owner: string
  picture: Picture
  face: Face | undefined
  toolkitName: string
  /** What the person can do with it; the row is left out where there is none. */
  actions?: ReactNode
  /** Where the leaf stands beside something, the way to put it away. */
  onFold?: () => void
  children: ReactNode
}) {
  return (
    <section className="shelf-leaf" aria-label={name} data-leaf={id} tabIndex={-1}>
      <div className="shelf-leaf-top">
        <div className="shelf-leaf-head">
          <span className="shelf-leaf-mark" {...(typeof picture === 'string' ? {} : { 'data-none': '' })}>
            {/* The toolkit's name is in what is said of the entry. */}
            <ToolkitLogo name={toolkitName} icon={face?.icon} size={24} />
            {picture === null && <span className="shelf-spoken">No picture was made of this one.</span>}
          </span>
          <div className="shelf-leaf-who">
            <h2 className="shelf-name">
              {name}
              {version !== undefined && ' '}
              {version !== undefined && <Chip className="num">v{version}</Chip>}
            </h2>
            <p className="shelf-what">
              <span className="num">{id}</span> {owner}
            </p>
          </div>
          {onFold && (
            <button type="button" className="molda-button molda-button-quiet" onClick={onFold}>
              Fold
            </button>
          )}
        </div>
        {actions !== undefined && actions !== null && <div className="shelf-leaf-act">{actions}</div>}
      </div>
      <div className="shelf-leaf-body">
        {typeof picture === 'string' && (
          <div className="shelf-leaf-picture">
            <img className="shelf-preview-img" src={picture} alt={`${name}, as a picture`} data-preview={id} />
          </div>
        )}
        {children}
      </div>
    </section>
  )
}

/** A chosen entry of the shelf. */
export function ShelfLeaf({ entry, face, uses, actions, onFold }: {
  entry: ShelfRow
  face: Face | undefined
  /** Where it is used, as far as main has said. */
  uses?: ShelfUses | null
  actions?: ReactNode
  onFold?: () => void
}) {
  const picture = useShelfPreview(entry.id, entry.version, entry.toolkit, true)
  const used = uses?.[entry.id]
  return (
    <Leaf
      id={entry.id}
      name={entry.name}
      version={entry.version}
      owner={`${entry.kindName} of ${entry.toolkitName}`}
      picture={picture}
      face={face}
      toolkitName={entry.toolkitName}
      actions={actions}
      onFold={onFold}
    >
      {entry.line !== '' && <EntryWords key={entry.id} text={entry.line} />}
      {entry.problems.map((problem, at) => (
        <p key={at} className="shelf-problem selectable">
          {shownWords(problem)}
        </p>
      ))}
      {used && <UsedIn uses={used} version={entry.version} />}
    </Leaf>
  )
}

/** A chosen entry of a toolkit's library. */
export function LibraryLeaf({ section, entry, face, how, actions, onFold }: {
  section: LibrarySection
  entry: LibraryRow
  face: Face | undefined
  how: How
  actions?: ReactNode
  onFold?: () => void
}) {
  const picture = useLibraryPreview(section.toolkit, section.id, entry.id, true)
  return (
    <Leaf
      id={entry.id}
      name={entry.name}
      owner={`${section.name} of ${section.toolkitName}`}
      picture={picture}
      face={face}
      toolkitName={section.toolkitName}
      actions={actions}
      onFold={onFold}
    >
      {entry.line !== '' && <p className="shelf-line selectable">{entry.line}</p>}
      <h3 className="shelf-how">How to use it</h3>
      <LibraryHow how={how} />
    </Leaf>
  )
}
