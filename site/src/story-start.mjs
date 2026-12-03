// What the home page runs for "How it works" before the story itself (`story.mjs`, with anime.js) and its drawings are
// fetched: that is once the section is near.

/** How near the section is, in the window's heights, when they are fetched. */
const NEAR = 1.5

/** The chat's question can be answered, played or not, and then nothing waits on the Map's line. */
export function answerable(doc) {
  const section = doc.getElementById('how-it-works')
  const ask = section.querySelector('.ask')
  ask.querySelector('.answers').addEventListener('click', (event) => {
    const button = event.target.closest('button')
    if (!button) return
    section.classList.add('answered')
    ask.querySelector('h4').textContent = 'Answered, and kept in the brief'
    ask.querySelector('.answers').textContent = button.dataset.answer
  })
}

/** Puts each drawing in the page in its picture's place, so that its pieces can be moved. Its own styles stay out. */
const inlined = (section) =>
  Promise.all(
    [...section.querySelectorAll('.pic img')].map(async (image) => {
      const answer = await fetch(image.getAttribute('src'))
      if (!answer.ok) throw new Error(`${answer.url}: ${answer.status}`)
      const drawing = (await answer.text()).replace(/<style>[\s\S]*?<\/style>/, '')
      image.parentElement.innerHTML = drawing
    })
  )

/**
 * Plays the story once it is near, and answers the way to stop. The room it takes played is made at once, so that
 * nothing under the reader moves when it arrives. Where it can't be fetched, the section stays as built.
 */
export function playWhenNear(doc) {
  const section = doc.getElementById('how-it-works')
  const story = section.querySelector('.story')
  const asBuilt = () => story.classList.remove('playing', 'waiting')
  let stopped = false
  let stop = null
  story.classList.add('playing', 'waiting')
  const observer = new IntersectionObserver(
    async (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      try {
        const [{ playStory }] = await Promise.all([import('./story.mjs'), inlined(section)])
        if (!stopped) stop = playStory(section)
      } catch (error) {
        asBuilt()
        console.error(error)
      }
    },
    { rootMargin: `${Math.round(innerHeight * NEAR)}px 0px` }
  )
  observer.observe(section)
  return () => {
    stopped = true
    observer.disconnect()
    stop?.()
    asBuilt()
  }
}
