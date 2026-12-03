// "New item": the form of the board's ghost card. The kind, of those that can be made now, each with its toolkit's logo,
// and the id. A kind that starts from a file asks for it once the button is pressed; one that needs more is listed to be
// asked of Claude, and cannot be chosen. It draws no field of a kind's shape (`MakeableKind.how`).

import { type FormEvent, useEffect, useId, useRef } from 'react'
import type { ItemSpec, MakeableKind } from '../../../shared/items'
import { itemIdProblem } from '../../../shared/ref'
import { Button } from '../kit/Button'
import { Field } from '../kit/Field'
import { Popover } from '../Popover'
import { ToolkitLogo } from '../ToolkitLogo'
import { useAway } from './useAway'

/** What the person has chosen and typed, which is kept while the form is put away. */
export interface NewItemDraft {
  /** The kind picked, as `keyOf` writes it; '' while none was. */
  kind: string
  id: string
}

export const NO_DRAFT: NewItemDraft = { kind: '', id: '' }

export interface NewItemFormProps {
  /** The kinds a new item can be made of now. */
  kinds: readonly MakeableKind[]
  /** The ids a new item cannot have, beside those MOLDA keeps: the items' and the links'. */
  taken: { items: readonly string[]; links: readonly string[] }
  draft: NewItemDraft
  onDraft: (draft: NewItemDraft) => void
  making: boolean
  /** Why the last one was not made. */
  problem: string | null
  onSubmit: (spec: ItemSpec) => void
  onCancel: () => void
}

/** What a kind is chosen by. Neither id has a space. */
const keyOf = ({ toolkit, kind }: MakeableKind): string => `${toolkit} ${kind}`

/** How a kind is made, in words, beside its toolkit; nothing for one that a press makes. */
const howWords = ({ how }: MakeableKind): string => (how === 'pick' ? ', from a file' : how === 'claude' ? ', ask Claude for this one' : '')

export function NewItemForm({ kinds, taken, draft, onDraft, making, problem, onSubmit, onCancel }: NewItemFormProps) {
  const group = useId()
  const rule = useId()
  // In main's own words, as it is typed. While one is made, its id arrives among the items'.
  const refused = draft.id === '' || making ? null : itemIdProblem(draft.id, [...taken.items], [...taken.links])
  const said = refused ?? problem
  const makes = (one: MakeableKind): boolean => one.how !== 'claude'
  // The one picked while it is still offered, else the first the form can make; none where all are Claude's to make.
  const kind = kinds.find((one) => keyOf(one) === draft.kind && makes(one)) ?? kinds.find(makes)
  const can = kind !== undefined && draft.id !== '' && refused === null && !making
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (can) onSubmit({ toolkit: kind.toolkit, kind: kind.kind, id: draft.id })
  }
  return (
    <form className="item-new" onSubmit={submit}>
      <h3 className="item-new-title">New item</h3>
      <div className="item-new-kinds" role="radiogroup" aria-label="Kind of the new item">
        {kinds.map((one) => (
          <label key={keyOf(one)} className="item-new-kind">
            <input
              type="radio"
              name={group}
              aria-label={`${one.name} (${one.toolkitName})${howWords(one)}`}
              checked={one === kind}
              disabled={!makes(one)}
              onChange={() => onDraft({ ...draft, kind: keyOf(one) })}
            />
            <ToolkitLogo {...(one.owner ?? { name: one.toolkitName })} size={24} />
            <b>{one.name}</b>
            <span className="item-new-how">{`${one.toolkitName}${howWords(one)}`}</span>
          </label>
        ))}
      </div>
      <label className="molda-field-label">
        Id
        <Field className="item-new-id" aria-label="Id of the new item" aria-describedby={rule} aria-invalid={refused !== null} spellCheck={false} maxLength={40} value={draft.id} onChange={(e) => onDraft({ ...draft, id: e.currentTarget.value })} />
      </label>
      <p className="item-new-note" id={rule}>
        Small letters, digits and hyphens, a letter first.
      </p>
      {kind?.how === 'pick' && <p className="item-new-note">A file is asked for next.</p>}
      {kind === undefined && <p className="item-new-note">Ask Claude in the chat to make one.</p>}
      {said !== null && (
        <p className="item-problem selectable" role="alert">
          {said}
        </p>
      )}
      <div className="item-new-actions">
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="ink" disabled={!can}>
          Make item
        </Button>
      </div>
    </form>
  )
}

/**
 * The form as it stands from the ghost card: the keys go to the kinds, Escape and a press outside put it away. While an
 * item is being made it stays: what is pressed then is the question main asks about it.
 */
export function NewItemCard({ anchor, moved, ...form }: NewItemFormProps & { anchor: HTMLElement | null; /** Another for each place the anchor has been moved to. */ moved: string }) {
  const inside = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const self = inside.current!
    ;(self.querySelector<HTMLElement>('input:checked') ?? self.querySelector<HTMLElement>('input:not(:disabled), button'))?.focus({ preventScroll: true })
  }, [])
  useAway(inside, anchor, form.onCancel, form.making)
  return (
    <Popover anchor={anchor} moved={moved} width={320} className="item-new-card" aria-label="New item" onClose={form.onCancel}>
      <div ref={inside}>
        <NewItemForm {...form} />
      </div>
    </Popover>
  )
}
