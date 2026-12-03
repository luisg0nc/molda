import type { ComponentProps } from 'react'
import { classes } from './classes'

/** The ground with its grid of dots, `--grid` apart (`styles/base.css`). */
export function Pegboard({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={classes('molda-pegboard', className)} {...rest} />
}
