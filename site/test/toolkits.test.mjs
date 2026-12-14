// The Toolkits page as built, before any script has run: what each toolkit is, as its manifest has it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { standingAside } from '../../scripts/lock-words.mjs'
import { pages, read, root, tags, words } from './pages.mjs'

const manifest = (id) => JSON.parse(readFileSync(join(root, 'toolkits', id, 'toolkit.json'), 'utf8'))
const REPOSITORY = 'https://github.com/luisg0nc'

const EXPECTED = [
  { id: 'torno', says: 'torno gives Claude the tools to model parts.', needs: /Nothing to install/, manual: '/torno/', repository: `${REPOSITORY}/torno` },
  { id: 'pino', says: 'pino gives Claude the tools to design circuit boards.', needs: /KiCad 10/, manual: '/pino/', repository: `${REPOSITORY}/pino` },
  { id: 'limite', says: 'limite lets Claude check whether a part is strong enough.', needs: /CalculiX 2\.20 or later/, manual: '/limite/', repository: `${REPOSITORY}/limite` },
  { id: 'tunel', says: 'tunel lets Claude see how air flows round a part.', needs: /OpenFOAM from ESI/, manual: '/tunel/', repository: `${REPOSITORY}/tunel` },
  { id: 'guia', says: 'guia lets Claude write a booklet: what you need, and how to put it together.', needs: /starts switched off in a new project/, manual: '/guia/', repository: `${REPOSITORY}/guia` }
]

/** The piece of the page that is one toolkit's: its `<article>`. */
const entry = (id) => {
  const found = read('toolkits/index.html').match(new RegExp(`<article[^>]*\\bid="${id}"[\\s\\S]*?</article>`))
  assert(found, `no entry for ${id}`)
  return found[0]
}

test('the page lists the five toolkits in order, and the example toolkit, which is for development, is no product of them', () => {
  const html = read('toolkits/index.html')
  const ids = tags(html).filter((tag) => tag.name === 'article').map((tag) => tag.attrs.id)
  assert.deepEqual(ids, ['torno', 'pino', 'limite', 'tunel', 'guia'])
  assert.deepEqual(ids, EXPECTED.map((one) => one.id))
  assert(!/example/i.test(words(html.replace(/<head[\s\S]*?<\/head>/, ''))), 'the page names the example')
  assert(!/example/i.test(html.match(/<meta name="description"[^>]*>/)?.[0] ?? ''), 'its description names the example')
})

test('each toolkit says its line and needs, with two links', () => {
  for (const { id, says, needs, manual, repository } of EXPECTED) {
    const html = entry(id)
    const text = words(html)
    assert(text.toLowerCase().includes(says.toLowerCase()), `${id} does not say "${says}": ${text}`)
    assert(needs.test(text), `${id}: what it needs on the computer`)
    const hrefs = tags(html).filter((tag) => tag.name === 'a').map((tag) => tag.attrs.href)
    assert(hrefs.includes(manual), `${id}: no link to ${manual}`)
    assert(hrefs.includes(repository), `${id}: no link to ${repository}`)
  }
})

// What the page takes from a manifest. With an exactly empty lock, of a toolkit that is not here it takes nothing.
const aside = standingAside(root, EXPECTED.map((one) => one.id))

for (const { id } of EXPECTED) {
  test(`${id}: its name, version, item kinds and logo are its manifest’s`, { skip: aside?.ids.includes(id) ? aside.why : false }, () => {
    const html = entry(id)
    const text = words(html)
    const { name, version, items, icon } = manifest(id)
    assert(text.includes(name), `${id}: its name`)
    assert(text.includes(version), `${id}: version ${version}`)
    for (const item of items) assert(text.includes(item.name), `${id}: the item kind ${item.name}`)
    // The tile: the toolkit's own drawing, or for one with none the app's neutral mark, its first letter.
    const logo = tags(html).find((tag) => (tag.attrs.class ?? '').split(' ').includes('logo'))
    assert(logo, `${id}: no logo`)
    if (icon) assert(logo.name === 'img' && logo.attrs.src, `${id}: its logo is not its drawing`)
    else assert.equal(logo.attrs['data-initial'], name[0].toUpperCase())
  })
}

test('the top navigation of every page links to it, and only it marks the link as the page', () => {
  for (const page of pages()) {
    const nav = page.html.match(/<nav aria-label="Site"[\s\S]*?<\/nav>/)?.[0]
    assert(nav, `${page.path} has no site navigation`)
    const link = nav.match(/<a [^>]*href="\/toolkits\/"[^>]*>([\s\S]*?)<\/a>/)
    assert(link && words(link[1]) === 'Toolkits', `${page.path} does not link to Toolkits`)
    assert.equal(/aria-current="page"/.test(link[0]), page.url === '/toolkits/', page.path)
  }
})
