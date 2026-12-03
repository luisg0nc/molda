import type { HTMLAttributes } from 'react'
import { classes } from './classes'

/** A few words in a pill: a kind, a count. */
export function Chip({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={classes('molda-chip', className)} {...rest} />
}
