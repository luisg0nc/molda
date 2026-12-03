import { useEffect, useState } from 'react'
import { nextTheme, type Theme } from '../../../shared/theme'
import { reason } from '../reason'
import { Button } from './Button'

const MARKS: Record<Theme, string> = {
  // A screen: the desktop's choice.
  system: 'M2.5 3.5h11v7h-11z M6 13.5h4 M8 10.5v3',
  // A sun.
  light: 'M8 5.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6 M8 1.5v1.8 M8 12.7v1.8 M1.5 8h1.8 M12.7 8h1.8 M3.4 3.4l1.3 1.3 M11.3 11.3l1.3 1.3 M12.6 3.4l-1.3 1.3 M4.7 11.3l-1.3 1.3',
  // A moon.
  dark: 'M13 9.6A5.4 5.4 0 0 1 6.4 3a5.4 5.4 0 1 0 6.6 6.6z'
}

/** The button as it shows a theme: its name says which it is, and which a press makes it. */
export function ThemeButton({ theme, onPick }: { theme: Theme; onPick(next: Theme): void }) {
  const next = nextTheme(theme)
  const name = `Theme: ${theme}. Switch to ${next}`
  return (
    <Button variant="quiet" className="molda-theme-toggle" aria-label={name} title={name} onClick={() => onPick(next)}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={MARKS[theme]} />
      </svg>
    </Button>
  )
}

/** The theme setting, in the bar: system, light, dark and round again. Main shows it and saves it. */
export function ThemeToggle() {
  /** Null until main has said what the setting is. */
  const [theme, setTheme] = useState<Theme | null>(null)
  useEffect(() => {
    let gone = false
    window.molda.theme.get().then(
      (saved) => !gone && setTheme((now) => now ?? saved),
      (e: unknown) => console.error(reason(e))
    )
    return () => {
      gone = true
    }
  }, [])
  if (theme === null) return null
  const pick = (next: Theme): void => {
    setTheme(next)
    // Main shows it before it saves it: what fails here is the save.
    window.molda.theme.set(next).catch((e: unknown) => console.error(reason(e)))
  }
  return <ThemeButton theme={theme} onPick={pick} />
}
