// "How it works", the home page's section, measured in a headless Chromium (`browser.mjs`): how it shares the page's one
// scroll with the model, that its first frame is the story's start wherever the page is opened, that it stands whole and
// still where it isn't played, that nothing of it is fetched before it is near, and that the last screen is reached with
// nothing still held.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { modelAt, storyAt } from '../src/model/scroll.mjs'
import { fadeOf, GROUPS, VIEWS } from '../src/model/views.mjs'
import { launch, open } from './browser.mjs'
import { dist, read } from './pages.mjs'

const { browser, skip } = await launch()

/** Room enough for the story to play: it stays as built under 1100 px wide or 660 px high. */
const PLAYS = [
  [1100, 660],
  [1280, 800],
  [1440, 900],
  [1920, 1080]
]
const WINDOW = { width: 1280, height: 800 }
const NAMES = ['You say it', 'torno builds the part', 'pino builds the board', 'A link checks the fit', "What's yours waits"]

/** The files of the played story: its script, which holds anime.js, and its drawings. */
const player = readdirSync(join(dist, '_astro')).filter((name) => name.endsWith('.js') && read(`_astro/${name}`).includes('strokeDashoffset'))
const ofStory = (path) => path.startsWith('/story/') || player.some((name) => path === `/_astro/${name}`)

test('the model draws nothing at the story’s stop nor at the last', () => {
  for (const group of GROUPS) assert(fadeOf(VIEWS.done, group) <= 0.01, `${group} is drawn`)
})

describe('"How it works" on the home page', { skip }, () => {
  after(() => browser?.close())

  /** Two frames on: the story paints in the next one after a scroll. */
  const settled = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const played = (page) => page.waitForSelector('.story.playing:not(.waiting)')

  const story = async ({ width, height } = WINDOW) => {
    const page = await open(browser, '/#how-it-works', { width, height, reducedMotion: 'no-preference' })
    await played(page)
    await settled(page)
    return page
  }

  /** To a fraction of what the story takes to play, and waits for the frame it paints. */
  const scrollTo = async (page, fraction) => {
    await page.evaluate((at) => {
      const section = document.getElementById('how-it-works')
      const box = section.querySelector('.story').getBoundingClientRect()
      const lead = Math.min(innerHeight * 0.75, box.top - section.getBoundingClientRect().top)
      scrollTo(0, scrollY + box.top - lead + at * (box.height - innerHeight + lead))
    }, fraction)
    await settled(page)
  }

  /** What the story draws, as it shows: every moved element's opacity and place, each cable's stroke, and the words. */
  const frame = (page) =>
    page.evaluate(() => {
      const moved = ['[data-item]', '.link', '.ask', '.cable', '.iso > *']
      const look = (node) => {
        const style = getComputedStyle(node)
        const round = (text) => text.replace(/-?\d+\.\d+/g, (number) => String(Math.round(Number(number) * 100) / 100))
        return [node.dataset?.item ?? node.dataset?.cable ?? node.getAttribute('class'), round(style.opacity), round(style.transform), round(style.strokeDashoffset), style.strokeDasharray].join(' | ')
      }
      return {
        drawn: moved.flatMap((selector) => [...document.querySelectorAll(`.how ${selector}`)].map(look)),
        typed: document.querySelector('.typed').textContent,
        chat: [...document.querySelectorAll('.log .msg')].filter((message) => !message.hidden).length
      }
    })

  /** The page's stops as the model reads them, and the story's box, in the page's own pixels. */
  const stops = (page) =>
    page.evaluate(() => {
      const section = document.getElementById('how-it-works')
      const box = section.querySelector('.story').getBoundingClientRect()
      const stops = [...document.querySelectorAll('main > [data-view]')]
      return {
        tops: stops.map((one) => one.offsetTop),
        views: stops.map((one) => one.dataset.view),
        how: stops.indexOf(section),
        story: { top: box.top + scrollY, height: box.height, intro: box.top - section.getBoundingClientRect().top },
        most: document.documentElement.scrollHeight - innerHeight,
        view: innerHeight
      }
    })

  test('stands before the last screen, which the page ends on', async () => {
    const page = await open(browser, '/', { ...WINDOW, reducedMotion: 'reduce' })
    const { views, how } = await stops(page)
    assert.deepEqual(views, ['whole', 'torno', 'pino', 'link', 'limite', 'done', 'done'])
    assert.equal(how, views.length - 2)
    assert.equal(await page.evaluate(() => document.querySelector('main > :last-child').id), 'start')
    await page.close()
  })

  for (const [width, height] of PLAYS) {
    test(`at ${width} by ${height}, no scroll moves both the model and the story`, async () => {
      const page = await story({ width, height })
      const found = await stops(page)
      const sectionTop = found.tops[found.how]
      let moved = { model: null, story: null }
      for (let scroll = 0; scroll <= found.most; scroll += 4) {
        const model = modelAt(scroll, found.tops)
        const shown = storyAt({ ...found.story, top: found.story.top - scroll }, found.view)
        // From the section's top on, the model is at a stop that draws nothing, or between two such.
        if (scroll >= sectionTop) assert(model >= found.how, `at ${scroll} the model is at ${model}`)
        else assert.equal(shown, 0, `at ${scroll}, above the section, the story is at ${shown}`)
        if (model < found.how) moved.model = scroll
        if (shown > 0) moved.story ??= scroll
      }
      assert(moved.model < sectionTop && sectionTop < moved.story, JSON.stringify({ ...moved, sectionTop }))
      // And the page paints what that says: at the section's top the story has not begun.
      await scrollTo(page, 0)
      assert.equal((await frame(page)).typed, '')
      await page.close()
    })

    test(`at ${width} by ${height}, the played window and its steps fit in the window, in the header’s frame`, async () => {
      const page = await story({ width, height })
      await scrollTo(page, 0.9)
      const found = await page.evaluate(() => {
        const box = (selector) => {
          const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect()
          return { top, bottom, left, right }
        }
        const cards = [...document.querySelectorAll('.how .map .card')].map((card) => card.getBoundingClientRect())
        return {
          window: box('.how .window'),
          steps: box('.how .steps'),
          map: box('.how .map'),
          cards: cards.map(({ top, bottom, left, right }) => ({ top, bottom, left, right })),
          brand: box('.top .brand'),
          nav: box('.top nav'),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      await page.close()
      assert.equal(found.overflow, 0, 'the page scrolls sideways')
      assert(Math.abs(found.window.left - found.brand.left) <= 1, 'the window’s left edge is not the frame’s')
      assert(Math.abs(found.window.right - found.nav.right) <= 1, 'the window’s right edge is not the frame’s')
      assert(found.window.top >= 0 && found.steps.bottom <= height, `the stage does not fit: ${JSON.stringify(found.steps)}`)
      for (const card of found.cards) {
        assert(card.left >= found.map.left && card.right <= found.map.right + 1 && card.bottom <= found.map.bottom + 1, `a card leaves the board: ${JSON.stringify(card)}`)
      }
    })
  }

  for (const [width, height, reducedMotion] of [...PLAYS.map((size) => [...size, 'no-preference']), [1280, 800, 'reduce'], [390, 844, 'no-preference'], [1000, 800, 'no-preference']]) {
    test(`at ${width} by ${height} (${reducedMotion}), the last screen is reached with nothing still held`, async () => {
      const page = await open(browser, '/', { width, height, reducedMotion })
      for (const where of ['the last screen’s top', 'the page’s end']) {
        await page.evaluate((end) => {
          const last = document.getElementById('start')
          scrollTo(0, end ? document.documentElement.scrollHeight : last.getBoundingClientRect().top + scrollY)
        }, where === 'the page’s end')
        // The story arrives, if it plays here, and paints.
        await page.waitForFunction(() => !document.querySelector('.story.waiting'))
        await settled(page)
        const found = await page.evaluate(() => {
          const bottom = (selector) => document.querySelector(selector).getBoundingClientRect().bottom
          const held = [...document.querySelectorAll('body *')]
            .filter((node) => ['sticky', 'fixed'].includes(getComputedStyle(node).position))
            .filter((node) => {
              const box = node.getBoundingClientRect()
              return box.bottom > 0 && box.top < innerHeight && box.height > 0
            })
            .map((node) => node.className)
          return { held, stage: bottom('.how .stage'), section: bottom('.how'), last: document.getElementById('start').getBoundingClientRect().top }
        })
        // The model's canvas is the one thing fixed to the window, and it draws nothing here (above).
        assert.deepEqual(found.held.filter((name) => name !== 'viewport'), [], `${where}: something is held`)
        assert(found.stage <= 1 && found.section <= 1, `${where}: the story is still in the window, to ${found.section}`)
        assert(found.last <= 1, `${where}: the last screen begins ${found.last} px down`)
      }
      await page.close()
    })
  }

  test('opens at its address with no card, question or cable drawn', async () => {
    const page = await story()
    const seen = await page.evaluate(() => {
      const opacity = (selector) => Number(getComputedStyle(document.querySelector(selector)).opacity)
      const cable = (name) => {
        const style = getComputedStyle(document.querySelector(`[data-cable="${name}"]`))
        return { hidden: Number(style.opacity) === 0, offset: parseFloat(style.strokeDashoffset), length: parseFloat(style.strokeDasharray) }
      }
      return {
        ask: opacity('.how .ask'),
        arm: opacity('[data-item="arm"]'),
        box: opacity('[data-item="box"]'),
        buttons: opacity('[data-item="buttons"]'),
        link: opacity('.how .link'),
        cables: ['box', 'buttons', 'arm'].map(cable),
        section: document.getElementById('how-it-works').getBoundingClientRect().top,
        said: [...document.querySelectorAll('.log .msg')].filter((message) => message.getClientRects().length > 0).map((message) => message.textContent)
      }
    })
    assert.deepEqual(seen.said, [], 'the chat has already said something')
    assert(seen.section >= 0 && seen.section <= 40, `the section is ${seen.section} px down`)
    assert.equal(seen.ask, 0, 'the question is drawn')
    assert.equal(seen.arm, 0, 'the arm’s card is drawn')
    assert.equal(seen.box, 0, 'the box’s card is drawn')
    assert.equal(seen.buttons, 0, 'the buttons’ card is drawn')
    assert.equal(seen.link, 0, 'the link’s card is drawn')
    for (const [at, cable] of seen.cables.entries()) {
      // Two cables are drawn by their stroke, the third is shown by its opacity.
      assert(cable.hidden || cable.offset === cable.length, `cable ${at} is drawn: ${JSON.stringify(cable)}`)
    }
    await page.close()
  })

  // Until its fonts arrive the chapter above the section is taller in these windows, and it shrinks under a reader who
  // has already landed.
  for (const [width, height, reducedMotion] of [[1280, 800, 'no-preference'], [1440, 900, 'no-preference'], [1100, 660, 'reduce'], [390, 844, 'reduce']]) {
    test(`at ${width} by ${height} (${reducedMotion}), opened at its address, it stays at its top when the fonts arrive late`, async () => {
      const place = () => {
        const section = document.getElementById('how-it-works')
        return { top: section.getBoundingClientRect().top, down: section.offsetTop }
      }
      let before
      const page = await open(browser, '/#how-it-works', {
        width,
        height,
        reducedMotion,
        beforeFonts: async (page) => {
          await page.waitForFunction(() => Math.abs(document.getElementById('how-it-works').getBoundingClientRect().top) <= 40)
          if (reducedMotion === 'no-preference') await played(page)
          await settled(page)
          before = await page.evaluate(place)
        }
      })
      await settled(page)
      const after = await page.evaluate(place)
      await page.close()
      assert.notEqual(after.down, before.down, 'the fonts moved nothing above the section, so this holds nothing')
      // Within a pixel, which is what a scroll rounds to.
      assert(Math.abs(after.top) <= 1, `the section is ${after.top} px down, having landed ${before.top} px down`)
    })
  }

  test('opened already scrolled to the middle of it, as a reload leaves it, it shows the frame that scrolling there reaches', async () => {
    const reached = await story()
    await scrollTo(reached, 0.5)
    const wanted = await frame(reached)
    // Not the first frame, and not the last: some of the story is played.
    assert.notEqual(wanted.typed, '')
    assert(wanted.drawn.some((line) => /\| 0 \|/.test(line)), 'every card is already drawn at the middle')
    const left = await reached.evaluate(() => scrollY)
    // The scroll is kept by the reload, which draws before any scroll event.
    await reached.reload()
    await played(reached)
    await settled(reached)
    // The browser now and then puts the page back a little short of where it was (76 px, seen about one time in five),
    // so the frame is held to the one that scrolling to where it landed reaches.
    const landed = await reached.evaluate(() => scrollY)
    assert(Math.abs(landed - left) <= 100, `left at ${left} px, the reload put the page at ${landed} px`)
    const there = await story()
    await there.evaluate((y) => scrollTo(0, y), landed)
    await settled(there)
    assert.equal(await there.evaluate(() => scrollY), landed)
    assert.deepEqual(await frame(reached), landed === left ? wanted : await frame(there))
    await there.close()
    await reached.close()
  })

  test('PROBE, temporary: forty reloads part way down, with what moved the scroll', async () => {
    const seen = {}
    for (let i = 0; i < 40; i++) {
      const page = await story()
      await scrollTo(page, 0.5)
      await page.addInitScript(() => {
        const log = []
        window.__log = log
        let last = ''
        const say = (what) => {
          const how = document.getElementById('how-it-works')
          const high = (selector) => document.querySelector(selector)?.offsetHeight
          const rest = [Math.round(scrollY), document.documentElement?.scrollHeight, how?.offsetTop, how?.offsetHeight, high('main > .chapter.right:has(+ .how)'), high('.how .intro h2'), high('.chapter.first .copy'), document.fonts.status, [...document.fonts].filter((f) => f.status === 'loading').map((f) => f.family.replace(/\W/g, '') + f.weight + f.unicodeRange.slice(0, 6)).join(','), document.querySelector('.story')?.className].join(' ')
          if (what !== 'frame' || rest !== last) log.push([Math.round(performance.now()), what, rest].join(' '))
          last = rest
        }
        for (const name of ['scroll', 'DOMContentLoaded', 'load', 'pageshow']) addEventListener(name, () => say(name))
        document.fonts.addEventListener('loadingdone', () => say('fontsdone'))
        let n = 0
        const frames = () => { say('frame'); if (n++ < 200) requestAnimationFrame(frames) }
        requestAnimationFrame(frames)
      })
      const left = await page.evaluate(() => scrollY)
      await page.reload()
      await played(page)
      await settled(page)
      const off = left - (await page.evaluate(() => scrollY))
      seen[off] = (seen[off] ?? 0) + 1
      if (seen[off] <= 2) console.log(`PROBE ${i} off ${off}\n` + (await page.evaluate(() => window.__log)).map((line) => 'PROBELOG ' + line).join('\n'))
      await page.close()
    }
    console.log('PROBE off -> times', JSON.stringify(seen))
  })

  /** What the Map's line and the chat's question say, of what shows. */
  const head = (page) =>
    page.evaluate(() => {
      const seen = (selector) => {
        const node = document.querySelector(selector)
        return node && node.getClientRects().length > 0 ? node.innerText.replace(/\s+/g, ' ').trim() : null
      }
      return {
        unsaid: seen('.how .line .unsaid'),
        count: seen('.how .line .count'),
        unchecked: seen('.how .line .unchecked'),
        due: seen('.how .line .due'),
        open: seen('.how .line .open'),
        question: seen('.how .chat .ask') !== null
      }
    })

  /** To where the story stands at `p` of its timeline, as its own scroll has it. */
  const scrollToStory = async (page, p) => {
    await page.evaluate((at) => {
      const section = document.getElementById('how-it-works')
      const box = section.querySelector('.story').getBoundingClientRect()
      const lead = Math.min(innerHeight * 0.75, box.top - section.getBoundingClientRect().top)
      scrollTo(0, scrollY + box.top - lead + at * (box.height - innerHeight + lead))
    }, p)
    await settled(page)
  }

  test('the Map’s head is one line, which counts the brief’s entries and says what waits, and the question is in the chat', async () => {
    const page = await story()
    const none = { unsaid: null, unchecked: null, due: null, open: 'Open the Brief', question: false }
    for (const [p, wanted] of [
      [0, { ...none, unsaid: 'Say what you are making', count: '0 entries' }],
      [0.4, { ...none, count: '1 entry' }],
      [0.65, { ...none, count: '2 entries', unchecked: '1 not checked' }],
      [0.76, { ...none, count: '2 entries' }],
      [0.93, { ...none, count: '3 entries', due: '1 waiting for you', question: true }],
      // And back: the scroll plays it either way.
      [0.4, { ...none, count: '1 entry' }]
    ]) {
      await scrollToStory(page, p)
      assert.deepEqual(await head(page), wanted, `at ${p}`)
    }
    assert.equal(await page.evaluate(() => document.querySelectorAll('.how .map button, .how .map .ask').length), 0, 'the Map asks the question')
    await page.close()
  })

  for (const [width, height] of PLAYS) {
    test(`at ${width} by ${height}, the played Map’s head is one line, its words cut, and the question is all in the chat`, async () => {
      const page = await story({ width, height })
      for (const p of [0.65, 0.97]) {
        await scrollToStory(page, p)
        // The question slides up as it comes.
        await settled(page)
        const found = await page.evaluate(() => {
          const box = (node) => node.getBoundingClientRect()
          const line = document.querySelector('.how .line')
          const words = line.querySelector('.words')
          const parts = [...line.children].filter((part) => part.getClientRects().length > 0)
          const middles = parts.map((part) => box(part).top + box(part).height / 2)
          const ask = document.querySelector('.how .ask')
          return {
            height: box(line).height,
            apart: Math.max(...middles) - Math.min(...middles),
            // One line of them, and where it is too narrow for all, cut with a mark of what is left out.
            cut: getComputedStyle(words).whiteSpace === 'nowrap' && getComputedStyle(words).textOverflow === 'ellipsis',
            long: words.scrollWidth > words.clientWidth,
            words: box(words).width,
            // Of what is drawn: a card not yet hung waits above its place, unseen.
            clear: [...document.querySelectorAll('.how .map .card:not(.line)')].filter((card) => Number(getComputedStyle(card).opacity) > 0).every((card) => box(card).top >= box(line).bottom),
            ask: ask.getClientRects().length > 0 ? { top: box(ask).top, bottom: box(ask).bottom, composer: box(document.querySelector('.how .composer')).top, head: box(document.querySelector('.how .chat h3')).bottom } : null
          }
        })
        assert(found.height <= 60 && found.apart <= 4, `the head is not one line: ${JSON.stringify(found)}`)
        assert(found.cut && found.words >= 80 && (width > 1280 || found.long), `the words are not cut to the line: ${JSON.stringify(found)}`)
        assert(found.clear, `a card is under the line at ${p}`)
        if (p === 0.97) assert(found.ask.top >= found.ask.head && found.ask.bottom <= found.ask.composer, `the question does not fit the chat: ${JSON.stringify(found.ask)}`)
      }
      await page.close()
    })
  }

  for (const [mode, reducedMotion] of [['played', 'no-preference'], ['as built', 'reduce']]) {
    test(`${mode}, the question answered in the chat no longer waits on the Map`, async () => {
      const page = await open(browser, '/#how-it-works', { ...WINDOW, reducedMotion })
      if (mode === 'played') {
        await played(page)
        await scrollToStory(page, 0.97)
        await settled(page)
      }
      await page.getByRole('button', { name: 'Micro USB' }).click()
      assert.deepEqual(await head(page), { unsaid: null, count: '3 entries', unchecked: null, due: null, open: 'Open the Brief', question: true })
      const said = await page.evaluate(() => document.querySelector('.how .ask').innerText.replace(/\s+/g, ' '))
      assert.match(said, /Answered, and kept in the brief.*J1: USB-C or micro USB\? Micro USB$/)
      // Playing on does not ask again.
      if (mode === 'played') {
        await scrollToStory(page, 0.4)
        await scrollToStory(page, 0.97)
        assert.equal((await head(page)).due, null)
      }
      await page.close()
    })
  }

  test('each drawing’s file holds all of its drawing, since a picture cuts off what is outside its box', async () => {
    const page = await open(browser, '/', { ...WINDOW, reducedMotion: 'reduce' })
    for (const id of ['arm', 'box', 'buttons']) {
      await page.evaluate((svg) => (document.body.innerHTML = svg), read(`story/${id}.svg`))
      const found = await page.evaluate(() => {
        const svg = document.querySelector('svg')
        const drawn = svg.getBBox()
        const box = svg.viewBox.baseVal
        return { drawn: [drawn.x, drawn.y, drawn.x + drawn.width, drawn.y + drawn.height], box: [box.x, box.y, box.x + box.width, box.y + box.height] }
      })
      const [left, top, right, bottom] = found.drawn
      assert(left >= found.box[0] && top >= found.box[1] && right <= found.box[2] && bottom <= found.box[3], `${id}: ${JSON.stringify(found)}`)
    }
    await page.close()
  })

  test('less motion asked for part way stops it as built, and asked for no longer plays it again', async () => {
    const page = await story()
    await scrollTo(page, 0.3)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(() => !document.querySelector('.story.playing'))
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.log .msg')].filter((one) => one.hidden).length), 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => document.getElementById('how-it-works').scrollIntoView())
    await played(page)
    await page.close()
  })

  for (const [mode, options] of [
    ['less motion asked for', { reducedMotion: 'reduce' }],
    ['no script', { reducedMotion: 'no-preference', javaScriptEnabled: false }]
  ]) {
    test(`with ${mode}, it stands whole and still, every step in words`, async () => {
      const asks = []
      const page = await open(browser, '/#how-it-works', { ...WINDOW, ...options, asks })
      await page.evaluate(async () => {
        for (const image of document.querySelectorAll('.how img')) image.loading = 'eager'
        await Promise.all([...document.querySelectorAll('.how img')].map((image) => image.decode()))
      })
      const found = await page.evaluate(() => {
        const seen = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).opacity === '1'
        const how = document.getElementById('how-it-works')
        return {
          playing: !!how.querySelector('.playing'),
          stage: getComputedStyle(how.querySelector('.stage')).position,
          steps: [...how.querySelectorAll('.steps li')].filter((step) => seen(step.querySelector('button')) && seen(step.querySelector('p'))).map((step) => step.querySelector('button').textContent),
          hidden: [...how.querySelectorAll('.map .card, .line .words, .line .count, .line .due, .line .open, .log .msg, .chat .ask, .pic img')].filter((one) => !seen(one)).length,
          drawings: [...how.querySelectorAll('.pic img')].map((image) => image.naturalWidth > 0)
        }
      })
      assert.deepEqual(found, { playing: false, stage: 'static', steps: NAMES, hidden: 0, drawings: [true, true, true] })
      assert.deepEqual(asks.filter((path) => player.some((name) => path.endsWith(name))), [], 'the player is fetched')
      await page.close()
    })
  }

  for (const [width, height, reducedMotion] of [[1280, 800, 'no-preference'], [1920, 1080, 'no-preference'], [1280, 800, 'reduce'], [390, 844, 'no-preference']]) {
    test(`at ${width} by ${height} (${reducedMotion}), nothing of the story is fetched until it is near`, async () => {
      assert.equal(player.length, 1, `the player is ${player.join(', ') || 'not a file of its own'}`)
      const asks = []
      const page = await open(browser, '/', { width, height, reducedMotion, asks })
      await page.waitForLoadState('networkidle')
      assert.deepEqual(asks.filter(ofStory), [])
      const plays = width >= 1100 && reducedMotion === 'no-preference'
      await page.evaluate(() => document.getElementById('how-it-works').scrollIntoView())
      if (plays) await played(page)
      await page.waitForLoadState('networkidle')
      await page.waitForFunction(() => [...document.querySelectorAll('.how .pic img')].every((image) => image.complete))
      assert.deepEqual([...new Set(asks.filter((path) => path.startsWith('/story/')))].sort(), ['/story/arm.svg', '/story/box.svg', '/story/buttons.svg'])
      assert.equal(asks.some((path) => path.endsWith(player[0])), plays)
      await page.close()
    })
  }
})
