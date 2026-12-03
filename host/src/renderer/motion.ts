// The one way the window animates. With motion off it does nothing, so an animation only ever brings something to where
// its stylesheet already has it: it starts from somewhere else, never ends there. Nothing waits on one.

import {
  animate as run,
  type AnimationOptions,
  type DOMTargetsParam,
  type JSAnimation,
  type RenderableCallbacks,
  type TickableCallbacks,
  type TimerOptions,
  type TweenOptions,
  type TweenParamsOptions
} from 'animejs'
import { underTest } from './state/underTest'

/** Whether anything moves now: not under reduced motion, which is asked each time, and not in a window under test. */
export function motionOn(): boolean {
  if (typeof window === 'undefined' || underTest()) return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** What of an element the window moves. One that is not here is added here before it is animated. */
type Moved = 'opacity' | 'translateX' | 'translateY' | 'rotate' | 'scale'

/**
 * What `animate` takes: what moves (elements, lists of them, selectors), anime.js's options by their names, and what
 * is moved. anime.js's own `AnimationParams` takes any name at all, as something to move, so a misspelt one would
 * pass: this lists what it takes.
 */
type Params = { targets: DOMTargetsParam } & TimerOptions &
  AnimationOptions &
  TweenParamsOptions &
  TickableCallbacks<JSAnimation> &
  RenderableCallbacks<JSAnimation> &
  Partial<Record<Moved, TweenOptions>>

/** anime.js's `animate`, its targets among the rest; null, and nothing done, with motion off. */
export function animate({ targets, ...params }: Params): JSAnimation | null {
  return motionOn() ? run(targets, params) : null
}
