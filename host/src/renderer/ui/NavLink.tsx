import type { AnchorHTMLAttributes } from 'react'

/**
 * A link among the bar's: it changes what the window shows and goes to no address. The one on show is marked with
 * `aria-current`.
 */
export function NavLink({ current, onFollow, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { current: boolean; onFollow: () => void }) {
  return (
    <a
      {...rest}
      href="#"
      draggable={false}
      aria-current={current ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault()
        onFollow()
      }}
    >
      {children}
    </a>
  )
}
