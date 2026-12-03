// The shelf as main lists it, for whoever draws it: the Shelf room, and in a project the bar's overlay. Main alone
// changes it. It is asked again at each change of the shelf, and of the project's items.

import { useCallback, useEffect, useState } from 'react'
import type { ShelfListing, ShelfUses } from '../../shared/shelf'
import { reason } from '../ui/reason'

/** Where each entry is used, read from the known projects anew for each listing; null until main has said. */
export function useShelfUses(listing: ShelfListing | null): ShelfUses | null {
  const [uses, setUses] = useState<ShelfUses | null>(null)
  useEffect(() => {
    if (!listing) return
    let current = true
    window.molda.shelf.uses().then(
      (found) => current && setUses(found),
      (e: unknown) => console.error(e)
    )
    return () => {
      current = false
    }
  }, [listing])
  return uses
}

export interface Shelf {
  /** Null until main has answered. */
  listing: ShelfListing | null
  /** Why the shelf could not be read, or why what was last asked of it was refused. */
  problem: string | null
  /** One change is on its way. */
  busy: boolean
  /** Asks main for a change; its refusal is `problem`. */
  ask(change: () => Promise<unknown>): void
}

/** What a read of the shelf tells: the listing, or why there is none. A read that works takes that why away. */
export type ShelfRead = { listing: ShelfListing; unread: null } | { unread: string }

/** Reads the shelf: only the newest read is told, and none once `stop` was called. */
export function shelfReader(list: () => Promise<ShelfListing>, tell: (read: ShelfRead) => void): { read(): void; stop(): void } {
  let latest = 0
  return {
    read() {
      const mine = ++latest
      void list().then(
        (listing) => {
          if (mine === latest) tell({ listing, unread: null })
        },
        (e: unknown) => {
          if (mine === latest) tell({ unread: reason(e) })
        }
      )
    },
    stop() {
      latest++
    }
  }
}

export function useShelf(projectId: string | null): Shelf {
  const [listing, setListing] = useState<ShelfListing | null>(null)
  // Kept apart: a read that works says nothing of what was refused, and the shelf changes under a refusal.
  const [unread, setUnread] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const reader = shelfReader(
      () => window.molda.shelf.list(projectId),
      (read) => {
        if ('listing' in read) setListing(read.listing)
        setUnread(read.unread)
      }
    )
    const offs = [window.molda.shelf.onChange(reader.read), ...(projectId === null ? [] : [window.molda.items.onChange(reader.read)])]
    reader.read()
    return () => {
      reader.stop()
      for (const off of offs) off()
    }
  }, [projectId])

  const ask = useCallback((change: () => Promise<unknown>): void => {
    setBusy(true)
    setRefused(null)
    void change()
      .catch((e: unknown) => setRefused(reason(e)))
      .finally(() => setBusy(false))
  }, [])

  return { listing, problem: refused ?? unread, busy, ask }
}
