import { useSyncExternalStore } from 'react'

const sized = (told: () => void): (() => void) => {
  window.addEventListener('resize', told)
  return () => window.removeEventListener('resize', told)
}

/** The window's width now. Drawn with no window, it is one with room for everything. */
export const useWindowWidth = (): number => useSyncExternalStore(sized, () => window.innerWidth, () => Infinity)
