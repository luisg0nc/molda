// What the quickstart's drawing and a chapter's contents do as the page is read. The pages are whole without it.

/** The last of `marks` whose top is above `line` of the window; the last of all at the page's end. */
function reached(marks, line) {
  if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) return marks.at(-1)
  let now = marks[0]
  for (const mark of marks) if (mark.getBoundingClientRect().top < innerHeight * line) now = mark
  return now
}

function onScrolled(read) {
  let queued = false
  const soon = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      read()
    })
  }
  addEventListener('scroll', soon, { passive: true })
  addEventListener('resize', soon)
  read()
}

/** Lights the blocks of the package that the section being read is about. */
export function followReading(doc) {
  const sections = [...doc.querySelectorAll('[data-lit]')]
  const drawing = doc.querySelector('.drawing')
  const say = doc.querySelector('[data-say-here]')
  if (!sections.length || !drawing) return
  const first = say.textContent
  let now = null
  drawing.classList.add('following')
  onScrolled(() => {
    const section = reached(sections, 0.55)
    if (section === now) return
    now = section
    const lit = section.dataset.lit.split(' ')
    for (const slab of drawing.querySelectorAll('[data-slab]')) slab.classList.toggle('lit', lit.includes(slab.dataset.slab))
    // What a step is about rises out of the stack, unless it is about all that comes in the download.
    drawing.classList.toggle('lifting', !section.hasAttribute('data-still'))
    say.textContent = section.dataset.say ?? first
  })
}

/** Marks in a chapter's contents the heading being read, and how far down the cable that is. */
export function followContents(doc) {
  const list = doc.querySelector('[data-contents]')
  if (!list) return
  const links = [...list.querySelectorAll('a')]
  const heads = links.map((link) => doc.getElementById(decodeURIComponent(link.hash.slice(1))))
  if (!links.length || heads.some((head) => head === null)) return
  onScrolled(() => {
    const now = heads.indexOf(reached(heads, 0.38))
    links.forEach((link, i) => {
      link.classList.toggle('now', i === now)
      link.classList.toggle('seen', i < now)
    })
    list.style.setProperty('--read', String(links.length > 1 ? now / (links.length - 1) : 1))
  })
}
