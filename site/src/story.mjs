// "How it works", played: one anime.js timeline, 1000 long, that the scroll seeks. Words and lights follow the same
// number. The section as built is the last frame, and stopping puts it back. `story-start.mjs` fetches this once the
// section is near, with its drawings in place.
import { createTimeline, stagger } from 'animejs'
import { storyAt, storyScroll } from './model/scroll.mjs'

/** Each light: the points of the story where its state and its words change. */
const LIGHTS = {
  box: [[0, '', 'Nothing built yet'], [0.28, 'busy', 'Building'], [0.38, 'ok', 'Built, #1']],
  buttons: [[0, '', 'Nothing built yet'], [0.47, 'busy', 'Building'], [0.57, 'ok', 'Built, #1']],
  arm: [[0, '', 'Nothing built yet'], [0.88, 'busy', 'Building'], [0.95, 'ok', 'Built, #1']],
  link: [[0, '', 'Not checked yet'], [0.72, 'ok', null]]
}

/** When Claude's question comes, at the chat's foot: just after Claude says there is one (`Story.astro`). */
const ASKED = 0.85

/** The Map's line: from each point of the story, the brief's entries, those not checked and the questions that wait. */
const HEAD = [
  [0, 0, 0, 0],
  [0.07, 1, 0, 0],
  [0.6, 2, 1, 0],
  [0.72, 2, 0, 0],
  [ASKED, 3, 0, 1]
]

/** Plays the story of `section`, and answers the way to stop. */
export function playStory(section) {
  const $ = (selector) => section.querySelector(selector)
  const $$ = (selector) => [...section.querySelectorAll(selector)]
  const story = $('.story')
  const typed = $('.typed')
  const words = typed.textContent
  const verdict = $('[data-word="link"]').textContent
  const steps = $$('.steps li')
  story.classList.add('playing')

  const item = (id) => $(`[data-item="${id}"]`)
  /** A cable from the foot of one card to the head, or the foot, of another. `offset*` leaves out the timeline's moves. */
  function cable(name, from, to, end, underneath) {
    const a = [from.offsetLeft + from.offsetWidth / 2, from.offsetTop + from.offsetHeight - 4]
    const b = [to.offsetLeft + to.offsetWidth * end, to.offsetTop + (underneath ? to.offsetHeight - 4 : 4)]
    const sag = underneath ? 60 : 30
    $(`[data-cable="${name}"]`).setAttribute('d', `M ${a[0]} ${a[1]} C ${a[0]} ${a[1] + sag}, ${b[0]} ${b[1] + (underneath ? sag : -sag)}, ${b[0]} ${b[1]}`)
  }
  function wire() {
    cable('box', item('box'), $('.link'), 0.28)
    cable('buttons', item('buttons'), $('.link'), 0.72)
    cable('arm', item('arm'), item('box'), 0.5, true)
  }

  wire()
  const strokes = ['box', 'buttons'].map((name) => $(`[data-cable="${name}"]`))
  const timeline = createTimeline({ autoplay: false, defaults: { ease: 'outCubic' } })
  const hang = (target, at) => timeline.add(target, { opacity: [0, 1], y: [-48, 0], rotate: [-4, 0], duration: 100, ease: 'outBack' }, at)
  const draw = (id, at) => {
    const pieces = $$(`[data-item="${id}"] .iso > *`)
    timeline.add(pieces, { opacity: [0, 1], y: [-14, 0], duration: 30, delay: stagger(90 / pieces.length) }, at)
  }
  hang(item('box'), 190)
  draw('box', 290)
  hang(item('buttons'), 390)
  draw('buttons', 480)
  hang($('.link'), 600)
  for (const path of strokes) {
    const long = path.getTotalLength()
    path.style.strokeDasharray = String(long)
    timeline.add(path, { strokeDashoffset: [long, 0], duration: 80, ease: 'inOutSine' }, 650)
  }
  // It slides up as it comes, as the app's does.
  timeline.add($('.ask'), { opacity: [0, 1], y: [40, 0], duration: 70 }, ASKED * 1000)
  hang(item('arm'), 850)
  draw('arm', 895)
  timeline.add($('[data-cable="arm"]'), { opacity: [0, 1], duration: 40 }, 950)
  timeline.add({ held: 0 }, { held: 1, duration: 10 }, 990)

  // A tween is rendered only once the timeline has reached it, so one that the first seek never gets to keeps the still
  // page's look, not its `from` values. Played to the end and back, each has been rendered; paint seeks from there.
  timeline.seek(timeline.duration)
  timeline.seek(0)

  /** The story's box in the window, and how tall the heading over it is. */
  function box() {
    const { top, height } = story.getBoundingClientRect()
    return { top, height, intro: top - section.getBoundingClientRect().top }
  }
  const progress = () => storyAt(box(), innerHeight)

  /** The line's count and what of the brief it points at, at a mark of `HEAD`. An answer takes the wait away (`story.css`). */
  function say([, entries, unchecked, waiting]) {
    $('.line .count').textContent = `${entries} ${entries === 1 ? 'entry' : 'entries'}`
    $('.line .unchecked').textContent = `${unchecked} not checked`
    $('.line .unchecked').hidden = unchecked === 0
    $('.line .due').textContent = `${waiting} waiting for you`
    $('.line .due').hidden = waiting === 0
  }

  function paint(p) {
    timeline.seek(p * 1000)
    const letters = Math.round(Math.min(1, Math.max(0, (p - 0.01) / 0.15)) * words.length)
    typed.textContent = words.slice(0, letters)
    $('.caret').style.visibility = letters === words.length ? 'hidden' : 'visible'
    for (const [key, marks] of Object.entries(LIGHTS)) {
      const [, state, said] = marks.filter((mark) => p >= mark[0]).at(-1)
      for (const dot of $$(`[data-light="${key}"]`)) dot.className = `dot ${state}`
      $(`[data-word="${key}"]`).textContent = said ?? verdict
    }
    for (const message of $$('.log .msg')) message.hidden = p < Number(message.dataset.from)
    // Hidden until it comes, so that it takes none of the chat's room.
    $('.ask').hidden = p < ASKED
    say(HEAD.filter((mark) => p >= mark[0]).at(-1))
    const now = Math.max(0, steps.filter((step) => p >= Number(step.dataset.from)).length - 1)
    steps.forEach((step, i) => step.classList.toggle('now', i === now))
    const caption = steps[now].querySelector('p').textContent
    if ($('.caption').textContent !== caption) $('.caption').textContent = caption
    $('.rail div').style.transform = `scaleX(${p})`
  }

  let queued = 0
  const scrolled = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0
      paint(progress())
    })
  }
  const resized = () => {
    wire()
    scrolled()
  }
  const chosen = (event) => {
    const step = event.target.closest('li')
    if (!event.target.closest('button') || !step) return
    scrollTo({ top: storyScroll(Number(step.dataset.to), box(), innerHeight, scrollY), behavior: 'smooth' })
  }
  paint(progress())
  story.classList.remove('waiting')
  let running = true
  section.ownerDocument.fonts.ready.then(() => {
    if (!running) return
    wire()
    paint(progress())
  })
  addEventListener('scroll', scrolled, { passive: true })
  addEventListener('resize', resized)
  $('.steps ol').addEventListener('click', chosen)

  return () => {
    running = false
    cancelAnimationFrame(queued)
    removeEventListener('scroll', scrolled)
    removeEventListener('resize', resized)
    $('.steps ol').removeEventListener('click', chosen)
    timeline.revert()
    story.classList.remove('playing')
    typed.textContent = words
    for (const path of $$('.cable')) path.removeAttribute('style')
    for (const message of $$('.log .msg')) message.hidden = false
    $('.ask').hidden = false
    say(HEAD.at(-1))
    for (const [key] of Object.entries(LIGHTS)) {
      for (const dot of $$(`[data-light="${key}"]`)) dot.className = 'dot ok'
      $(`[data-word="${key}"]`).textContent = key === 'link' ? verdict : 'Built, #1'
    }
  }
}
