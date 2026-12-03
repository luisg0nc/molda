// A component with hooks, pressed and typed in with no window: a harness holds its hooks and draws it again after each
// step, which is how React renders a component again with no DOM (`react-dom/server`). A step is given what the
// component returned, whose elements it can find and call. Only the component's own elements are there: one that
// another component draws is not.

import { isValidElement, type ReactElement, type ReactNode, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

export type Props = Record<string, any>

/** Every element in what a component returned, in the order they are read. */
export function elements(node: ReactNode): Array<ReactElement<Props>> {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Props>(node)) return []
  return [node, ...elements(node.props.children as ReactNode)]
}

/** The words in an element, as read. */
export function words(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(words).join('')
  return isValidElement<Props>(node) ? words(node.props.children as ReactNode) : ''
}

/** The one element that fits. */
export function find(tree: ReactNode, fits: (element: ReactElement<Props>) => boolean): ReactElement<Props> {
  const found = elements(tree).filter(fits)
  if (found.length !== 1) throw new Error(`${found.length} elements fit, not one`)
  return found[0]!
}

/** The button or other element whose words are these. */
export const named = (tree: ReactNode, name: string): ReactElement<Props> =>
  find(tree, (one) => typeof one.props.onClick === 'function' && words(one) === name)

/** Draws `component` once more after each step, and gives the markup it ends with. */
export function drive<P extends object>(component: (props: P) => ReactNode, props: P, steps: Array<(tree: ReactNode) => void>): string {
  function Harness() {
    const [at, setAt] = useState(0)
    const tree = component(props)
    if (at < steps.length) {
      steps[at]!(tree)
      setAt(at + 1)
    }
    return <>{tree}</>
  }
  return renderToStaticMarkup(<Harness />)
}
