// The mark of each kind of entry, drawn in lines. It says nothing by itself: the kind's name is beside it, or its
// button's title.

import type { EntryKind } from '@molda/sdk'

const PATHS: Record<EntryKind, string> = {
  words: 'M3 4.5h10M3 8h10M3 11.5h6',
  requirement: 'M5.5 2.5h5a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM5.3 8.2l1.8 1.8 3.6-3.8',
  decision: 'M3 8.5l3 3 7-7',
  question: 'M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM6.4 6.4a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.6-.7 1.1M8 11.3v.1',
  reference: 'M4 2.5h5.5l3 3v8h-8.5zM9.5 2.5v3h3'
}

export function KindIcon({ kind, size = 14 }: { kind: EntryKind; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[kind]} />
    </svg>
  )
}
