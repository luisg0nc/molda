import type { InputHTMLAttributes, ReactNode } from 'react'
import { classes } from './classes'

/** A field of one line. With a `label` it is inside it; without one, whoever uses it names it. */
export function Field({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) {
  const input = <input className={classes('molda-field', className)} {...rest} />
  if (label === undefined) return input
  return (
    <label className="molda-field-label">
      <span>{label}</span>
      {input}
    </label>
  )
}
