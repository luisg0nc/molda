// The Display card: how a 3D view looks, under its camera's controls. It stays up while the person works in the view, so
// that a change is seen as it is made: it is no popover, and no press outside or Escape elsewhere puts it away.

import type { KeyboardEvent, ReactNode, Ref } from 'react'
import type { Display, DrawStyle, Ground, Others } from '../../shared/display'
import { displayActions, useDisplay } from '../state/display'
import { hint, pressed } from '../state/keys'

/** The little pictures beside the words, drawn with the words' colour. */
const ICONS: Record<Ground | DrawStyle | Others, ReactNode> = {
  floor: <path d="M1.5 11 8 14.5 14.5 11 8 7.5zM4.75 9.25l6.5 3.5M11.25 9.25l-6.5 3.5M8 7.5V1.5" />,
  pattern: <path d="M2.5 2.5h11v11h-11zM2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11" />,
  plain: <path d="M2.5 2.5h11v11h-11z" />,
  edges: (
    <>
      <path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" fill="currentColor" fillOpacity=".35" />
      <path d="M2 5l6 3.5L14 5M8 8.5v6" />
    </>
  ),
  shaded: <path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" fill="currentColor" />,
  'see-through': (
    <>
      <path d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6" />
      <path d="M8 1.5V8M2 11l6-3 6 3" strokeDasharray="1.5 1.5" />
    </>
  ),
  wireframe: <path d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6M2 11l6-2.5 6 2.5M2 5l12 6M14 5 2 11" />,
  ghosts: (
    <>
      <path d="M2 5h7v8H2z" fill="currentColor" />
      <path d="M11 3h3v9h-3z" strokeDasharray="1.5 1.5" />
    </>
  ),
  hidden: <path d="M2 5h7v8H2z" fill="currentColor" />
}

interface Choice<Value> {
  value: Value
  words: string
}

const GROUND: ReadonlyArray<Choice<Ground>> = [
  { value: 'floor', words: 'Floor grid' },
  { value: 'pattern', words: 'Pattern' },
  { value: 'plain', words: 'Plain' }
]
const STYLE: ReadonlyArray<Choice<DrawStyle>> = [
  { value: 'edges', words: 'Edges' },
  { value: 'shaded', words: 'Shaded' },
  { value: 'see-through', words: 'See-through' },
  { value: 'wireframe', words: 'Wireframe' }
]
const OTHERS: ReadonlyArray<Choice<Others>> = [
  { value: 'ghosts', words: 'Ghosts' },
  { value: 'hidden', words: 'Hidden' }
]

/** One choice: a row of buttons of which one is pressed. */
function Choices<Field extends keyof Display>({ name, field, choices, chosen }: { name: string; field: Field; choices: ReadonlyArray<Choice<Display[Field]>>; chosen: Display[Field] }) {
  return (
    <div className="display-row" role="group" aria-label={name}>
      {choices.map(({ value, words }) => (
        <button key={value} type="button" aria-pressed={value === chosen} onClick={() => displayActions.set({ [field]: value })}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {ICONS[value]}
          </svg>
          {words}
        </button>
      ))}
    </div>
  )
}

export interface DisplayCardProps {
  /** Said under Style, of what could not be drawn as chosen. */
  note?: string
  /** Escape with the focus in the card: it closes, and the focus goes to its button. */
  onClose(): void
  ref?: Ref<HTMLDivElement>
}

export function DisplayCard({ note, onClose, ref }: DisplayCardProps) {
  const { ground, style, others } = useDisplay()
  const keyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (!pressed(e, 'sheet.close')) return
    // No further: elsewhere Escape keeps its meaning, leaving what is shown alone among it.
    e.preventDefault()
    e.stopPropagation()
    onClose()
  }
  return (
    <div ref={ref} className="display-card" role="group" aria-label="Display" onKeyDown={keyDown}>
      <h4>
        Background <kbd aria-hidden="true">{hint('view.ground')}</kbd>
      </h4>
      <Choices name="Background" field="ground" choices={GROUND} chosen={ground} />
      <h4>Style</h4>
      <Choices name="Style" field="style" choices={STYLE} chosen={style} />
      {note !== undefined && (
        <p className="display-note" role="status">
          {note}
        </p>
      )}
      <h4>With "Only", the others are</h4>
      <Choices name={'With "Only", the others are'} field="others" choices={OTHERS} chosen={others} />
    </div>
  )
}
