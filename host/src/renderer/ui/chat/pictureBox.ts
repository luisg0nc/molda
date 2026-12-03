// The pictures in each chat's box, kept for a session apart from the pane that draws them: one pasted just before the
// pane leaves still comes to the box. Pictures are taken in one hand-over at a time for a session, so that each is counted
// against those already there, and while any is under way the box says so and nothing is sent (`Composer.tsx`).

import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { reason } from '../reason'
import { takePictures, type TakenPicture } from './pictureIntake'

export interface PictureBox {
  pictures: TakenPicture[]
  /** The hand-overs whose pictures are not in the box yet. */
  taking: number
  /** What came of the hand-overs that ended since the pane last heard: the words of what was refused, null where all was taken. */
  news: { words: string | null } | null
}

const EMPTY: PictureBox = { pictures: [], taking: 0, news: null }

export function pictureBoxes(take: typeof takePictures = takePictures) {
  const store = createStore<Record<string, PictureBox>>(() => ({}))
  /** The end of each session's line of hand-overs. */
  const lines = new Map<string, Promise<void>>()
  const of = (sessionId: string): PictureBox => store.getState()[sessionId] ?? EMPTY
  const change = (sessionId: string, to: (box: PictureBox) => Partial<PictureBox>): void => store.setState({ [sessionId]: { ...of(sessionId), ...to(of(sessionId)) } })

  async function takeIn(sessionId: string, files: File[]): Promise<void> {
    let taken: TakenPicture[] = []
    let refused: string[]
    try {
      ;({ taken, refused } = await take(files, of(sessionId).pictures.length))
    } catch (e) {
      refused = [reason(e)]
    }
    change(sessionId, (box) => {
      const words = [...new Set([...(box.news?.words ? [box.news.words] : []), ...refused])]
      return { pictures: [...box.pictures, ...taken], taking: box.taking - 1, news: { words: words.length > 0 ? words.join(' ') : null } }
    })
  }

  return {
    store,
    of,
    /** Pictures pasted or dropped. It does not reject. */
    add(sessionId: string, files: File[]): Promise<void> {
      if (files.length === 0) return Promise.resolve()
      change(sessionId, (box) => ({ taking: box.taking + 1 }))
      const done = (lines.get(sessionId) ?? Promise.resolve()).then(() => takeIn(sessionId, files))
      lines.set(sessionId, done)
      return done
    },
    set(sessionId: string, to: (pictures: TakenPicture[]) => TakenPicture[]): void {
      change(sessionId, (box) => ({ pictures: to(box.pictures) }))
    },
    /** The pane has said the news. */
    heard(sessionId: string): void {
      change(sessionId, () => ({ news: null }))
    }
  }
}

export const boxes = pictureBoxes()

export const usePictureBox = (sessionId: string): PictureBox => useStore(boxes.store, (all) => all[sessionId] ?? EMPTY)
