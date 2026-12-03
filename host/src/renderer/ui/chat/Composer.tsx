import { type DragEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { hint, pressed, which } from '../../../shared/keys'
import { useChat } from '../../state/chat'
import { composerInsert, spliced } from '../../state/composerInsert'
import { navActions } from '../../state/nav'
import { reason } from '../reason'
import { boxes, usePictureBox } from './pictureBox'
import type { TakenPicture } from './pictureIntake'
import { giveKeysBack } from '../typing'
import { SelectionChip } from './SelectionChip'
import { TasksBar } from './Tasks'

/** A prompt not yet sent, kept for a session while its pane is not shown. Its pictures are kept beside it (`pictureBox.ts`). */
const drafts = new Map<string, string>()

/** The files a drag carries, whatever they are: a drop of anything else is the page's own. */
const carriesFiles = (e: DragEvent): boolean => [...e.dataTransfer.types].includes('Files')

/**
 * The foot of the chat: the box a prompt is written in. Enter sends and Shift+Enter breaks the line. While the agent
 * works the prompt is queued by the CLI, and "Stop" (or Escape) interrupts it; at rest Escape gives the keys back, as
 * a field does. While a permission or a plan waits, what is written can be the answer to it.
 */
export function Composer({ sessionId, live, working, onSent }: { sessionId: string; live: boolean; working: boolean; onSent: () => void }) {
  const [text, setText] = useState(() => drafts.get(sessionId) ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  // Pictures pasted or dropped: each is brought under what is sent as it is added (`pictureIntake.ts`), up to 8.
  const { pictures, taking, news } = usePictureBox(sessionId)
  const setPictures = (to: (now: TakenPicture[]) => TakenPicture[]): void => boxes.set(sessionId, to)
  const [dropping, setDropping] = useState(false)
  // What was sent with pictures, until its turn is known to have gone on: a turn the CLI refuses gives it back.
  const sent = useRef<{ text: string; pictures: TakenPicture[]; lastTurn: string | undefined } | null>(null)
  const chat = useChat(sessionId)
  const waiting = chat?.items.findLast((i) => i.kind === 'ask' && i.state === 'open' && i.toolName !== 'AskUserQuestion')
  const openAsk = waiting?.kind === 'ask' ? waiting : undefined
  const field = useRef<HTMLTextAreaElement>(null)
  // Kept as it is written, so that it is there when the pane comes back.
  useEffect(() => void drafts.set(sessionId, text), [sessionId, text])
  // What was refused of a hand-over is said beside the box, though the pane was away as it ended.
  useEffect(() => {
    if (!news) return
    setProblem(news.words)
    boxes.heard(sessionId)
  }, [sessionId, news])
  // A turn the CLI refused for its pictures says why (its line in the chat does too), and what was written comes back to the box.
  const lastTurn = chat?.items.findLast((i) => i.kind === 'turn')
  useEffect(() => {
    const was = sent.current
    if (!was || !lastTurn || lastTurn.kind !== 'turn' || lastTurn.id === was.lastTurn) return
    sent.current = null
    if (lastTurn.ok || lastTurn.stopped) return
    // Only a turn that said nothing and did nothing before it failed is the pictures' doing.
    const items = chat?.items ?? []
    const prompt = items.findLastIndex((i) => i.kind === 'user' && i.images.length > 0)
    if (prompt < 0 || items.slice(prompt + 1).some((i) => i.kind !== 'turn' && i.kind !== 'context' && i.kind !== 'note')) return
    setText((now) => (now === '' ? was.text : now))
    setPictures((now) => (now.length === 0 ? was.pictures : now))
    setProblem(`Claude Code did not take the pictures${lastTurn.error ? `: ${lastTurn.error}` : ''}`)
  }, [lastTurn?.id])

  /** Pictures pasted or dropped: taken in under what is sent, and what is refused is said in words beside the box. */
  function addPictures(files: File[]): void {
    if (live) void boxes.add(sessionId, files)
  }

  // A chat that has just come up is there to be written in.
  useEffect(() => {
    if (live) field.current?.focus({ preventScroll: true })
  }, [])

  // A toolkit's `chat.insert` writes here, while the box can be written in. The caret is put once the text is drawn.
  const caret = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (caret.current === null) return
    field.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [text])
  useEffect(() => {
    if (!live) return
    return composerInsert.register({
      put(inserted) {
        const box = field.current
        if (!box) return
        const next = spliced(box.value, box.selectionStart, box.selectionEnd, inserted)
        caret.current = next.caret
        setText(next.value)
      },
      focus: () => field.current?.focus({ preventScroll: true })
    })
  }, [live])

  async function send(): Promise<void> {
    const prompt = text.trim()
    // A picture still being taken in belongs to this prompt: it waits for it, in the box.
    if (prompt === '' || !live || boxes.of(sessionId).taking > 0) return
    const held = boxes.of(sessionId).pictures
    setText('')
    setPictures(() => [])
    navActions.promptSent()
    setProblem(null)
    onSent()
    sent.current = held.length > 0 ? { text: prompt, pictures: held, lastTurn: lastTurn?.id } : null
    try {
      await window.molda.chat.send(sessionId, { text: prompt, ...(held.length > 0 ? { images: held.map((one) => ({ data: one.data })) } : {}) })
    } catch (e) {
      // Nothing was sent: what was written, and the pictures, are given back, unless more has been written since.
      sent.current = null
      setText((now) => (now === '' ? prompt : now))
      setPictures((now) => (now.length === 0 ? held : now))
      setProblem(reason(e))
    }
  }

  /** The text as the answer to the card that waits: it refuses with it as the reason, and the agent goes on with it. */
  function denyAndSend(): void {
    const message = text.trim()
    if (message === '' || !live || !openAsk) return
    setText('')
    navActions.promptSent()
    setProblem(null)
    onSent()
    window.molda.chat.answer(sessionId, openAsk.requestId, { allow: false, message })
  }

  /** The turn stopped, as the button does. */
  function stop(): void {
    setProblem(null)
    window.molda.chat.interrupt(sessionId).catch((e: unknown) => setProblem(reason(e)))
  }

  // At rest the send button is a round one with an arrow. While Claude works, or beside "Deny and send", it takes a word: what it does is not the usual.
  const arrow = !working && !openAsk

  return (
    <div className="chat-foot">
      {/* Above the box, while Claude works: how far its list is, and what it does now. */}
      <TasksBar items={chat?.items ?? []} working={working} />
      {/* What a prompt carries of the selection. An answer to a card that waits is no prompt, and carries none. */}
      {live && !openAsk && <SelectionChip />}
      <div
        className="chat-composer chat-box"
        data-dropping={dropping ? '' : undefined}
        onDragOver={(e) => {
          if (!live || !carriesFiles(e)) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          setDropping(false)
          if (!live || !carriesFiles(e)) return
          e.preventDefault()
          addPictures([...e.dataTransfer.files])
        }}
      >
        {pictures.length > 0 && (
          <ul className="chat-attached" aria-label="Pictures to send">
            {pictures.map((one) => (
              <li key={one.id}>
                <img src={`data:${one.mediaType};base64,${one.data}`} alt={`${one.name}, ${one.width} by ${one.height}`} />
                {one.smaller && <span className="chat-attached-note">sent smaller</span>}
                <button type="button" className="chat-attached-remove" aria-label={`Remove ${one.name}`} title="Remove" onClick={() => setPictures((now) => now.filter((p) => p.id !== one.id))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {taking > 0 && (
          <p className="chat-taking" role="status">
            Adding a picture…
          </p>
        )}
        <textarea
          ref={field}
          className="chat-input"
          data-chat-composer=""
          rows={2}
          value={text}
          disabled={!live}
          aria-label="Message to Claude Code"
          placeholder={live ? (pictures.length > 0 && text.trim() === '' ? 'Say what to do with the pictures' : openAsk ? 'Answer the card above, or say what to do instead' : working ? 'Claude Code is working: this goes next' : 'Message Claude Code') : 'The session has ended'}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            // Files on the clipboard and no text with them are pictures; text pastes as ever, whatever else came with it.
            const files = [...e.clipboardData.files]
            if (files.length === 0 || e.clipboardData.getData('text/plain') !== '') return
            e.preventDefault()
            addPictures(files)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            // A new line is the browser's own.
            if (pressed(e, 'chat.newline')) return
            // Escape stops whatever is selected; Ctrl+C with a selection is a copy, and the turn goes on.
            const stopKey = working && live ? which(e, 'chat.stop') : -1
            if (stopKey === 0 || (stopKey > 0 && e.currentTarget.selectionStart === e.currentTarget.selectionEnd)) {
              e.preventDefault()
              stop()
            } else if (pressed(e, 'chat.send')) {
              e.preventDefault()
              if (openAsk) denyAndSend()
              else void send()
            } else if (pressed(e, 'field.leave')) {
              e.preventDefault()
              giveKeysBack(e.currentTarget)
            }
          }}
        />
        <div className="chat-actions">
          <span className="spacer" />
          {live && (
            <kbd className="chat-hint num" aria-hidden="true">
              {working ? hint('chat.stop') : hint('chat.send')}
            </kbd>
          )}
          {working && live && (
            <button type="button" className="molda-button" title={`Stop the turn (${hint('chat.stop')})`} onClick={stop}>
              Stop
            </button>
          )}
          {openAsk && (
            <button type="button" className="molda-button molda-button-accent" disabled={!live || text.trim() === ''} title={`Refuse what the card asks, with this as what to do instead (${hint('chat.send')})`} onClick={denyAndSend}>
              Deny and send
            </button>
          )}
          <button
            type="button"
            className={`molda-button${openAsk ? '' : ' molda-button-accent'} chat-send${arrow ? ' chat-send-round' : ''}`}
            aria-label={arrow ? 'Send' : undefined}
            disabled={!live || text.trim() === '' || taking > 0}
            title={taking > 0 ? 'Sends once the picture is in the box' : openAsk ? 'Leave the card as it is and queue this for after it' : `Send (${hint('chat.send')})`}
            onClick={() => void send()}
          >
            {arrow ? (
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
              </svg>
            ) : working ? (
              'Queue'
            ) : (
              'Send'
            )}
          </button>
        </div>
      </div>
      {problem !== null && (
        <p className="chat-problem selectable" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
