/**
 * A field is done with (Enter kept what was typed, Escape left it as it was): the keys go back to the window.
 * What only the pointer took up gives them back when it is done with: a list, once chosen in (`chosen`).
 */
export function giveKeysBack(field: HTMLElement): void {
  field.blur()
}

/** The lists (`select`) last pressed on with the pointer: a choice made there is made with the pointer. */
const pointed = new WeakSet<Element>()

/**
 * What a list (`select`) is given so that a choice in it gives the keys back when it was made with
 * the pointer (`chosen`); one made with the keys leaves them in the list, for the next arrow.
 */
export const pointerChoice = {
  onPointerDown: (e: { currentTarget: Element }): void => void pointed.add(e.currentTarget),
  onKeyDown: (e: { currentTarget: Element }): void => void pointed.delete(e.currentTarget)
}

/**
 * A choice was made in a list (its `change`). Made with the pointer, it is done with, as a field is on Enter:
 * the keys go back to the window, and the next letter is not a choice in the list.
 */
export function chosen(list: HTMLElement): void {
  if (!pointed.has(list)) return
  pointed.delete(list)
  giveKeysBack(list)
}
