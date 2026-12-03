import type { HTMLAttributes, Ref } from 'react'
import { classes } from './classes'

export type TagTone = 'plain' | 'waiting' | 'failed'

export interface TagProps extends HTMLAttributes<HTMLElement> {
  /** The element hung, whichever `as` makes it. */
  ref?: Ref<HTMLDivElement>
  as?: 'div' | 'article' | 'section' | 'li'
  /** `waiting` wants the person; `failed` went wrong. The tone is a colour and a shape: the tag's words say it too. */
  tone?: TagTone
}

/** A card hung on the pegboard. */
export function Tag({ as = 'div', tone = 'plain', className, children, ...rest }: TagProps) {
  const Element = as as 'div'
  return (
    <Element className={classes('molda-tag', tone !== 'plain' && `molda-tag-${tone}`, className)} {...rest}>
      {children}
    </Element>
  )
}
