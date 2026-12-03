// How the home page's one scroll is shared. The model has the stretch down to "How it works": its last move ends before
// that section's top reaches the window's, and from there on its view draws nothing. The story has what follows: it
// stays at its first frame until the section's top is there. So the two never move for the same scroll
// (`test/story.test.mjs` holds it on the page as measured).

const clamp = (n) => Math.min(1, Math.max(0, n))
const smooth = (t) => t * t * (3 - 2 * t)

/**
 * Where the model is: a stop and how far to the next one, from the scroll and each stop's top. A stop holds still for
 * the first and the last part of the way to the next.
 */
export function modelAt(scroll, tops) {
  let i = 0
  while (i < tops.length - 1 && scroll >= tops[i + 1]) i++
  if (i === tops.length - 1) return i
  return i + smooth(clamp(((scroll - tops[i]) / (tops[i + 1] - tops[i]) - 0.15) / 0.7))
}

/**
 * How far below the window's top the story begins to play: as it rises, but never before the heading over it, `intro`
 * pixels tall, has reached the top.
 */
export const leadOf = (intro, view) => Math.min(view * 0.75, intro)

/**
 * How much of the story is played, 0 to 1, from where its box is in a window `view` pixels tall. It ends as the box's
 * foot reaches the window's, where the stage stops being held.
 */
export const storyAt = ({ top, height, intro }, view) => clamp((leadOf(intro, view) - top) / (height - view + leadOf(intro, view)))

/** The scroll, from where it is now, at which the story is that much played. */
export const storyScroll = (played, { top, height, intro }, view, scroll) => scroll + top - leadOf(intro, view) + played * (height - view + leadOf(intro, view))
