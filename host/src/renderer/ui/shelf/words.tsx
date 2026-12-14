// What the Shelf room and the shelf over a project both say of an entry of the shelf, and the filter over it.

import { useId, useState } from 'react'
import { hint } from '../../state/keys'
import type { ShelfRow, ShelfUse } from '../../../shared/shelf'
import { shownAt, shownWords } from '../../state/home'
import { Chip } from '../kit/Chip'
import { Field } from '../kit/Field'
import { ToolkitLogo } from '../ToolkitLogo'
import type { Face } from './pictures'
import { type Block, proseOf, proseSize } from './prose'
import { type Facet, facets, type Filter, filtering, NO_FILTER } from './rules'

/** What an entry is: its id, version, kind and toolkit, its whole line and what is wrong with it. */
export function ShelfEntryWords({ entry }: { entry: ShelfRow }) {
  const { id, toolkitName, kindName, version, line, problems } = entry
  return (
    <>
      <p className="shelf-what">
        <span className="num">{id}</span> <Chip className="num">v{version}</Chip> {kindName} of {toolkitName}
      </p>
      {line !== '' && <p className="shelf-line selectable">{line}</p>}
      {problems.map((problem, at) => (
        <p key={at} className="shelf-problem selectable">
          {shownWords(problem)}
        </p>
      ))}
    </>
  )
}

function BlockOf({ block }: { block: Block }) {
  if (block.kind === 'p') return <p className="selectable">{block.text}</p>
  return (
    <ul className="selectable">
      {block.items.map((item, at) => (
        <li key={at}>{item}</li>
      ))}
    </ul>
  )
}

/** The words of an entry's line: the first paragraph, and the rest behind "Read all". The caller keys it by entry, so a new one starts folded. */
export function EntryWords({ text }: { text: string; id: string }) {
  const [open, setOpen] = useState(false)
  const restId = useId()
  const blocks = proseOf(text)
  const [first, ...rest] = blocks
  if (!first) return null
  return (
    <div className="shelf-line">
      {first.kind === 'p' ? <p className="shelf-lede selectable">{first.text}</p> : <BlockOf block={first} />}
      {rest.length > 0 && (
        <>
          <div id={restId} className={open ? 'shelf-rest' : 'shelf-rest shelf-fade'}>
            {rest.map((block, at) => (
              <BlockOf key={at} block={block} />
            ))}
          </div>
          <button type="button" className="molda-button molda-button-quiet" aria-expanded={open} aria-controls={restId} onClick={() => setOpen(!open)}>
            {open ? 'Show less' : 'Read all'} <span className="shelf-none">{proseSize(text, blocks)}</span>
          </button>
        </>
      )}
    </div>
  )
}

/** The copies of an entry in the projects MOLDA knows. Only a list: nothing is updated from here. */
export function UsedIn({ uses, version }: { uses: ShelfUse[]; version: number }) {
  return (
    <div className="shelf-uses">
      <h3>Used in</h3>
      {uses.length === 0 ? (
        <p className="shelf-none">No copy in the projects MOLDA knows.</p>
      ) : (
        <ul>
          {uses.map((use) => (
            <li key={`${use.dir} ${use.item}`} className="shelf-use" title={shownAt(use.dir)}>
              <span>{use.project}</span> <span className="num">{use.item}</span> <Chip className="num">v{use.version}</Chip>
              {use.version < version && <span className="shelf-older"> newer on the shelf</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The field over a list: the shelf's filter, or a library's search. */
export function FilterField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field
      className="shelf-filter"
      type="search"
      aria-label={label}
      placeholder={placeholder}
      title={`${label} (${hint('shelf.filter')})`}
      spellCheck={false}
      autoComplete="off"
      data-shelf-filter=""
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  )
}

function Pills({ label, all, on, onPress, logoOf }: { label: string; all: Facet[]; on: string | null; onPress: (key: string | null) => void; logoOf?: (facet: Facet) => Face | undefined }) {
  return (
    <>
      <span className="shelf-chips-label">{label}</span>
      {all.map((one) => (
        <button key={one.key} type="button" className="shelf-chip" aria-pressed={on === one.key} onClick={() => onPress(on === one.key ? null : one.key)}>
          {logoOf && <ToolkitLogo name={one.name} icon={logoOf(one)?.icon} size={16} />}
          {one.name} <span className="shelf-count num">{one.count}</span>
        </button>
      ))}
    </>
  )
}

/** The shelf's filter: words, and a row of toolkits and kinds. A pressed one pressed again lets go. */
export function ShelfFilter({ entries, toolkits, filter, onFilter }: { entries: readonly ShelfRow[]; toolkits: readonly Face[]; filter: Filter; onFilter: (filter: Filter) => void }) {
  const there = facets(entries, filter.words)
  return (
    <>
      <FilterField label="Filter the shelf by words" placeholder="Filter: words in a name, id or line" value={filter.words} onChange={(words) => onFilter({ ...filter, words })} />
      {entries.length > 0 && (
        <div className="shelf-chips">
          <Pills label="Toolkit" all={there.toolkits} on={filter.toolkit} onPress={(toolkit) => onFilter({ ...filter, toolkit })} logoOf={(one) => toolkits.find((face) => face.id === one.key)} />
          <Pills label="Kind" all={there.kinds} on={filter.kind} onPress={(kind) => onFilter({ ...filter, kind })} />
        </div>
      )}
    </>
  )
}

/** The place of a list that a filter left empty. */
export function NoMatch({ filter, onFilter }: { filter: Filter; onFilter: (filter: Filter) => void }) {
  return (
    <div className="shelf-nothing">
      <p className="shelf-none">No entry matches.</p>
      {filtering(filter) && (
        <button type="button" className="molda-button" onClick={() => onFilter(NO_FILTER)}>
          Clear the filter
        </button>
      )}
    </div>
  )
}
