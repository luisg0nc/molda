// The load sequence of a room: its tags arrive one after another.

import { useCallback } from 'react'
import { animate } from '../motion'

/** Hangs what `selector` finds under `root`. Each ends where its stylesheet has it, so nothing is amiss with motion off. */
export function hang(root: ParentNode, selector: string): ReturnType<typeof animate> {
  const tags = [...root.querySelectorAll<HTMLElement>(selector)]
  if (tags.length === 0) return null
  return animate({
    targets: tags,
    translateY: { from: -10, to: 0 },
    opacity: { from: 0, to: 1 },
    delay: (_tag?: unknown, i = 0) => Math.min(i, 8) * 70,
    duration: 500,
    ease: 'outQuart'
  })
}

/** A ref that hangs the tags of a room once, as it comes into the page. */
export function useHang(selector: string): (node: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (node: HTMLElement | null) => {
      if (!node) return undefined
      const run = hang(node, selector)
      return () => {
        run?.revert()
      }
    },
    [selector]
  )
}
