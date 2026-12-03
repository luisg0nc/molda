// The buttons an open question is answered with. An option pressed is the answer; a question that takes several holds
// each one pressed until "Answer". Once asked, they are put by until main says what became of the question.

import { useState } from 'react'
import { MAX_ENTRY_TEXT } from '../../../shared/brief'
import { pressed } from '../../../shared/keys'
import { answerFor } from '../chat/ask'
import { useAct } from './act'

export interface Asked {
  text: string
  options: string[]
  multi: boolean
}

export interface AnswersProps {
  question: Asked
  onAnswer: (answer: string) => unknown
  /** A field for an answer that is none of the options; `behind`: it comes at the press of "Answer another way". */
  other?: boolean | 'behind'
}

export function Answers({ question, onAnswer, other = true }: AnswersProps) {
  const act = useAct()
  const [picked, setPicked] = useState<string[]>([])
  const [written, setWritten] = useState('')
  const [asking, setAsking] = useState(false)
  const field = other === true || (other === 'behind' && asking)
  const asAsked = { question: question.text, header: '', multi: question.multi, options: question.options.map((label) => ({ label, description: '' })) }
  const send = (answer: string | undefined): void => {
    if (answer !== undefined) act.run(() => onAnswer(answer), undefined, true)
  }
  const press = (label: string): void => {
    if (!question.multi) return send(label)
    setWritten('')
    setPicked(picked.includes(label) ? picked.filter((one) => one !== label) : [...picked, label])
  }
  return (
    <>
      <div className="entry-answers" role="group" aria-label={`Answers to ${question.text}`}>
        {question.options.map((label) => (
          <button key={label} type="button" className="molda-button entry-answer" aria-pressed={question.multi ? picked.includes(label) : undefined} disabled={act.busy} onClick={() => press(label)}>
            {label}
          </button>
        ))}
        {other === 'behind' && !asking && (
          <button type="button" className="molda-button molda-button-quiet entry-another" disabled={act.busy} onClick={() => setAsking(true)}>
            Answer another way
          </button>
        )}
        {field && (
          <input
            type="text"
            className="molda-field entry-other"
            aria-label={`Other answer to ${question.text}`}
            placeholder="Other"
            autoFocus={asking}
            maxLength={MAX_ENTRY_TEXT}
            disabled={act.busy}
            value={written}
            onChange={(e) => {
              setWritten(e.target.value)
              if (e.target.value.trim() !== '') setPicked([])
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !pressed(e, 'field.keep')) return
              e.preventDefault()
              send(answerFor(asAsked, picked, written))
            }}
          />
        )}
        {question.multi && (
          <button type="button" className="molda-button molda-button-ink entry-answer" disabled={act.busy || answerFor(asAsked, picked, written) === undefined} onClick={() => send(answerFor(asAsked, picked, written))}>
            Answer
          </button>
        )}
      </div>
      {act.problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {act.problem}
        </p>
      )}
    </>
  )
}
