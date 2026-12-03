import { memo, useMemo, useState } from 'react'
import { type ChatItem, type ChatWhere, shownPath, toolLabel } from '../../../shared/chat'
import { tildePath } from '../../../shared/homePath'
import { shownWords } from '../../state/home'
import { numbered } from '../numbered'
import { Diff } from './Diff'
import { editHunks, type Hunk, limitHunks } from './lineDiff'
import { useChatPlace } from './place'
import { ToolPictures } from './ToolPictures'

type Tool = Extract<ChatItem, { kind: 'tool' }>

/** How a tool stands, in a word of its own for each: the mark and the colour beside it only repeat it. */
const STATE_WORD: Record<Tool['state'], string> = { running: 'running', done: 'done', error: 'failed', stopped: 'stopped', denied: 'denied', cancelled: 'cancelled' }
/** How much of an input or a result is shown before "Show all". */
const SHOWN_LINES = 12
/** Past this, even "Show all" shows no more: the item holds no more than 50,000 characters, and a page of them is slow to lay out. */
const SHOW_ALL_LIMIT = 20_000

function inputText(input: unknown): string {
  if (typeof input === 'string') return input
  if (input === undefined || input === null) return ''
  try {
    return JSON.stringify(input, null, 2) ?? ''
  } catch {
    return String(input)
  }
}

/** Lines of monospace text, the first few, with a way to see them all. */
function Lines({ label, text }: { label: string; text: string }) {
  const [all, setAll] = useState(false)
  if (text === '') return null
  const lines = text.split('\n')
  const more = lines.length > SHOWN_LINES
  const shown = all || !more ? text : lines.slice(0, SHOWN_LINES).join('\n')
  return (
    <div className="chat-lines">
      <p className="chat-lines-label">{label}</p>
      <pre className="chat-pre selectable">
        {shown.length > SHOW_ALL_LIMIT ? `${shown.slice(0, SHOW_ALL_LIMIT)}…` : shown}
      </pre>
      {more && !all && (
        <button type="button" className="chat-more" onClick={() => setAll(true)}>
          Show all {numbered(`${lines.length} lines`)}
        </button>
      )}
    </div>
  )
}

/** What an `Edit` or a `MultiEdit` changed, as lines removed and added: the first few, with a way to see them all. */
function Changes({ hunks, input, where }: { hunks: Hunk[]; input: unknown; where: ChatWhere }) {
  const [all, setAll] = useState(false)
  const path = typeof (input as { file_path?: unknown }).file_path === 'string' ? (input as { file_path: string }).file_path : undefined
  const shown = limitHunks(hunks, SHOWN_LINES, all)
  return (
    <div className="chat-lines">
      <p className="chat-lines-label">Input</p>
      {path !== undefined && (
        <p className="chat-ask-lead selectable" title={tildePath(path, where.home)}>
          {shownPath(path, where)}
        </p>
      )}
      <Diff hunks={shown.hunks} />
      {shown.more > 0 && (
        <button type="button" className="chat-more" onClick={() => setAll(true)}>
          Show all {numbered(`${shown.more} more changed lines`)}
        </button>
      )}
    </div>
  )
}

/** A tool's line in three: what stands before the word that carries it, that word in bold, and what follows. `Read` carries its file and `Skill` its skill; MOLDA's tools carry their name; the others their own. */
export function labelParts(name: string, label: string, own: boolean): [string, string, string] {
  if (own) {
    const at = label.indexOf(' (')
    return at < 0 ? ['', label, ''] : ['', label.slice(0, at), label.slice(at)]
  }
  if (name === 'Read' || name === 'Skill') {
    const at = label.indexOf(' ')
    return at < 0 ? ['', label, ''] : [label.slice(0, at + 1), label.slice(at + 1), '']
  }
  const word = /^[^\s:]+/.exec(label)?.[0] ?? label
  return ['', word, label.slice(word.length)]
}

/**
 * A tool the agent used, as a card of one line: a mark of how it stands, what it did, and how it went in a word. It
 * opens to its input and its result. One of MOLDA's own is on a sunk ground. The mark of one under way turns half way
 * at each beat.
 */
export const ToolCard = memo(function ToolCard({ item, beat }: { item: Tool; beat: boolean }) {
  const [open, setOpen] = useState(false)
  const where = useChatPlace()
  const label = useMemo(() => toolLabel(item.name, item.input, where), [item.name, item.input, where])
  // The whole of it, the project's folder and all: only the home is shortened.
  const full = useMemo(() => toolLabel(item.name, item.input, { home: where.home }), [item.name, item.input, where.home])
  const [lead, strong, tail] = useMemo(() => labelParts(item.name, label, item.own), [item.name, label, item.own])
  // Only an open card needs its input as text.
  const hunks = useMemo(() => (open ? editHunks(item.name, item.input) : undefined), [open, item.name, item.input])
  const input = useMemo(() => (open && !hunks ? inputText(item.input) : ''), [open, hunks, item.input])
  return (
    <div className="chat-item chat-tool" data-kind="tool" data-own={item.own ? '' : undefined} data-state={item.state} data-open={open ? '' : undefined}>
      <div className="chat-tool-row">
        <button type="button" className="chat-tool-line" title={full} aria-label={full} aria-expanded={open} onClick={() => setOpen(!open)} />
        <span className="chat-tool-mark" data-beat={item.state === 'running' && !beat ? 'off' : undefined} aria-hidden="true" />
        <span className="chat-tool-label">
          {lead !== '' && numbered(lead)}
          <b>{numbered(strong)}</b>
          {numbered(tail)}
        </span>
        {item.steps !== undefined && <span className="chat-tool-steps">{numbered(`${item.steps} ${item.steps === 1 ? 'step' : 'steps'}`)}</span>}
        <span className="chat-tool-state">{STATE_WORD[item.state]}</span>
      </div>
      {open && (
        <div className="chat-tool-body">
          {hunks ? <Changes hunks={hunks} input={item.input} where={where} /> : <Lines label="Input" text={input} />}
          {item.inside !== undefined && item.inside.length > 0 && <Lines label="Inside" text={item.inside.map(shownWords).join('\n')} />}
          <Lines label="Result" text={item.result ?? ''} />
          <ToolPictures name={item.name} images={item.images} />
          {item.result === undefined && item.images.length === 0 && item.state !== 'running' && <p className="chat-lines-label">No result</p>}
        </div>
      )}
    </div>
  )
})
