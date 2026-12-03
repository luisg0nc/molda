import type { ButtonHTMLAttributes } from 'react'
import { classes } from './classes'

/** `accent` is the one that wants the person; `ink` the weightiest of the rest; `line` the usual one; `quiet` has no frame. */
export type ButtonVariant = 'ink' | 'line' | 'accent' | 'quiet'

export function Button({ variant = 'line', type = 'button', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={classes('molda-button', `molda-button-${variant}`, className)} {...rest} />
}
