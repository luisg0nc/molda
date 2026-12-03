// The handle on the chat's inner edge (`columnResize.tsx`), with the chat's widths (`shared/chatWidth.ts`). It is on
// the chat's left edge: to the left is a wider chat.

import { type MutableRefObject, useRef } from 'react'
import { CHAT_LEAST, chatWidthShown, greatestChatWidth } from '../../shared/chatWidth'
import { type ColumnDrag, columnDrag, columnKey, type Frames, resizerOf } from './columnResize'

export type ChatDrag = ColumnDrag

/** The width a key asks for, from this one: null for the default, undefined for a key that is not the handle's. */
export const chatKey = (key: string, shift: boolean, width: number, windowWidth: number): number | null | undefined =>
  columnKey(key, shift, width, -1, (asked) => chatWidthShown(asked, windowWidth))

/** A drag that began with the pointer at `from.x` and the chat `from.width` wide. */
export const chatDrag = (from: { x: number; width: number }, windowWidth: () => number, show: (width: number) => void, frames?: Frames): ChatDrag =>
  columnDrag(from, -1, (asked) => chatWidthShown(asked, windowWidth()), show, frames)

export interface ChatResizerProps {
  /** The width the chat has now. */
  width: number
  windowWidth: number
  /** Draws the chat this wide, and keeps nothing. */
  onShow: (width: number) => void
  /** The width the person chose, to draw and keep; null for the default. */
  onKeep: (width: number | null) => void
}

/** The handle, with the drag under way held by whoever draws it. */
export const handleOf = ({ width, windowWidth, onShow, onKeep }: ChatResizerProps, held: MutableRefObject<ChatDrag | null>) =>
  resizerOf(
    {
      label: 'Chat width',
      title: 'Drag to resize the chat. Double click for the default',
      className: 'column-resizer chat-resizer',
      width,
      least: CHAT_LEAST,
      most: greatestChatWidth(windowWidth),
      grows: -1,
      held: (asked) => chatWidthShown(asked, windowWidth),
      onShow,
      onKeep
    },
    held
  )

export function ChatResizer(props: ChatResizerProps) {
  return handleOf(props, useRef<ChatDrag | null>(null))
}
