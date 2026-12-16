// What every page of the built site holds to: its links, its head, that it names nobody's computer and that it asks
// no other server for anything.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join, posix } from 'node:path'
import { test } from 'node:test'
import { dist, files, pages, read, root, tags, words } from './pages.mjs'

const SITE = 'https://molda.luisg.me'
const all = pages()
const present = new Set(files())

/** The file of the built site that an address of its own names; null for none. */
function fileOf(pathname) {
  const path = decodeURIComponent(pathname).replace(/^\//, '')
  if (path === '' || path.endsWith('/')) return present.has(`${path}index.html`) ? `${path}index.html` : null
  return present.has(path) ? path : null
}

/** What a tag points at: a link a person follows, or something the browser fetches by itself. */
function pointers({ name, attrs }) {
  const found = []
  if (attrs.href !== undefined) {
    const fetched = name === 'link' && /stylesheet|preload|icon|manifest|preconnect|dns-prefetch/.test(attrs.rel ?? '')
    found.push([attrs.href, fetched])
  }
  if (attrs.src !== undefined) found.push([attrs.src, true])
  if (attrs.poster !== undefined) found.push([attrs.poster, true])
  for (const part of (attrs.srcset ?? '').split(',')) if (part.trim()) found.push([part.trim().split(/\s+/)[0], true])
  for (const [key, value] of Object.entries(attrs)) if (key.startsWith('data-src')) found.push([value, true])
  return found
}

test('no link inside the site is broken', () => {
  const ids = new Map(all.map((page) => [page.path, new Set(tags(page.html).map((tag) => tag.attrs.id).filter(Boolean))]))
  const broken = []
  for (const page of all) {
    for (const tag of tags(page.html)) {
      for (const [pointer] of pointers(tag)) {
        if (pointer.startsWith('data:')) continue
        const url = new URL(pointer, `${SITE}${page.url}`)
        if (url.origin !== SITE) continue
        const file = fileOf(url.pathname)
        if (file === null) broken.push(`${page.path}: ${pointer} is not in the site`)
        else if (url.hash && file.endsWith('.html') && !ids.get(file).has(decodeURIComponent(url.hash.slice(1)))) {
          broken.push(`${page.path}: ${pointer} has no such place`)
        }
      }
    }
  }
  // What a stylesheet names, and what a module imports.
  for (const path of present) {
    const named = path.endsWith('.css')
      ? [...read(path).matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(([, one]) => one)
      : path.endsWith('.js')
        ? [...read(path).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']+)["']/g)].map(([, one]) => one)
        : []
    for (const one of named) {
      if (one.startsWith('data:') || one.startsWith('#') || /^[a-z]+:/i.test(one)) continue
      const target = one.startsWith('/') ? one : posix.join('/', posix.dirname(path), one)
      if (fileOf(target.split(/[?#]/)[0]) === null) broken.push(`${path}: ${one} is not in the site`)
    }
  }
  assert.deepEqual(broken, [])
})

/** Every address the site has ever had. One is taken off this list on purpose, or not at all. */
const ADDRESSES = ['/', '/404.html', '/first-run/', '/guia/', '/how-it-works/', '/install/', '/limite/', '/part-and-board/', '/pino/', '/third-party-licenses.txt', '/toolkits/', '/torno/', '/tunel/', '/write-a-toolkit/']

test('every address the site ever had still answers', () => {
  assert.deepEqual(ADDRESSES.filter((address) => fileOf(address) === null), [])
})

test('/how-it-works/ leads to the home page’s section with no script, nothing on the site leads to it, and no header leads to the section', () => {
  const old = tags(read('how-it-works/index.html'))
  const refresh = old.find((tag) => tag.name === 'meta' && tag.attrs['http-equiv'] === 'refresh')
  assert.equal(refresh?.attrs.content, '0; url=/#how-it-works')
  assert(old.some((tag) => tag.name === 'a' && tag.attrs.href === '/#how-it-works' && tag.attrs.class?.includes('btn primary')), 'it has no link of its own')
  assert.equal(old.find((tag) => tag.attrs.rel === 'canonical')?.attrs.href, `${SITE}/`)
  assert(tags(read('index.html')).some((tag) => tag.attrs.id === 'how-it-works'), 'the home page has no such place')
  for (const page of all) {
    const links = tags(page.html).filter((tag) => tag.name === 'a')
    assert(!links.some((tag) => tag.attrs.href?.startsWith('/how-it-works')), `${page.path} links to the old address`)
    const header = page.html.match(/<header class="top"[\s\S]*?<\/header>/)?.[0]
    assert(header, `${page.path} has no header`)
    assert(!tags(header).some((tag) => tag.attrs.href?.endsWith('#how-it-works')), `${page.path}'s header leads to the section`)
  }
  // The pages' own buttons are what leads there.
  for (const path of ['index.html', 'part-and-board/index.html']) {
    assert(tags(read(path)).some((tag) => tag.name === 'a' && tag.attrs.href === '/#how-it-works' && tag.attrs.class?.includes('btn')), `${path} has no button to the section`)
  }
  for (const path of present) if (/sitemap/i.test(path)) assert(!read(path).includes('/how-it-works/'), `${path} names the old address`)
})

test('a relative link in a chapter or the guide is rewritten to one that leads somewhere', () => {
  const left = all.flatMap((page) =>
    tags(page.html)
      .map((tag) => tag.attrs.href)
      .filter((href) => href && /\.md($|#)|^\.\.?\//.test(href) && !href.startsWith('http'))
      .map((href) => `${page.path}: ${href}`)
  )
  assert.deepEqual(left, [])
})

test('no page names a local path', () => {
  const user = userInfo().username
  // The folders of the computer that built the site, a home of anybody's, and the folders a build leaves behind.
  const local = [root.replace(/\/$/, ''), homedir(), /\/home\/(?!you\b)[a-z_][a-z0-9_-]*\//i, /\/Users\/[A-Za-z]/, /file:\/\//, /\.worktrees\//, /\/tmp\/claude/, /\.demo-run/, /[A-Z]:\\Users\\/]
  if (user.length > 3 && user !== 'root' && user !== 'runner') local.push(new RegExp(`\\b${user}\\b`, 'i'))
  const found = []
  for (const path of present) {
    // The binary files too: a picture or a model can carry a path in it.
    const text = read(path)
    for (const one of local) {
      const hit = typeof one === 'string' ? (text.includes(one) ? one : null) : (text.match(one)?.[0] ?? null)
      if (hit) found.push(`${path}: ${hit}`)
    }
  }
  assert.deepEqual(found, [])
})

test('every page has a title and a description', () => {
  assert(all.length >= 9, `only ${all.length} pages`)
  const titles = new Map()
  for (const page of all) {
    const title = words(page.html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '')
    const description = tags(page.html).find((tag) => tag.name === 'meta' && tag.attrs.name === 'description')?.attrs.content ?? ''
    assert(title.length > 3, `${page.path} has no title`)
    assert(description.length > 30 && description.length < 200, `${page.path}'s description is ${description.length} characters`)
    assert(!titles.has(title), `${page.path} and ${titles.get(title)} have one title`)
    titles.set(title, page.path)
  }
})

test('every page gives a link to it a picture of 1200 x 630 that is in the site', () => {
  for (const page of all) {
    const metas = tags(page.html).filter((tag) => tag.name === 'meta')
    const said = (name) => metas.find((tag) => (tag.attrs.property ?? tag.attrs.name) === name)?.attrs.content
    const image = said('og:image')
    assert(image?.startsWith(`${SITE}/`), `${page.path}'s og:image is ${image}`)
    const file = fileOf(new URL(image).pathname)
    assert(file, `${page.path}: ${image} is not in the site`)
    // A PNG's first chunk is IHDR: its width and height are the two numbers from byte 16.
    const bytes = readFileSync(join(dist, file))
    assert.equal(bytes.toString('latin1', 1, 4), 'PNG', `${file} is no PNG`)
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, 630], `${file} is another size`)
    assert.deepEqual([said('og:image:width'), said('og:image:height')], ['1200', '630'], page.path)
    assert(said('og:image:alt'), `${page.path}'s picture has no words`)
    assert.equal(said('twitter:card'), 'summary_large_image', page.path)
    const own = tags(page.html).find((tag) => tag.attrs.rel === 'canonical')?.attrs.href ?? `${SITE}/404.html`
    assert.equal(said('og:url'), own, page.path)
  }
})

test('nothing is fetched from another origin', () => {
  const found = []
  for (const page of all) {
    for (const tag of tags(page.html)) {
      for (const [pointer, fetched] of pointers(tag)) {
        if (!fetched || pointer.startsWith('data:')) continue
        if (new URL(pointer, `${SITE}${page.url}`).origin !== SITE) found.push(`${page.path}: ${pointer}`)
      }
    }
    for (const [, one] of page.html.matchAll(/(?:url\(\s*['"]?|@import\s+['"])((?:https?:)?\/\/[^'")]+)/g)) found.push(`${page.path}: ${one}`)
  }
  for (const path of present) {
    if (path.endsWith('.css')) {
      for (const [, one] of read(path).matchAll(/(?:url\(\s*['"]?|@import\s+['"])((?:https?:)?\/\/[^'")]+)/g)) found.push(`${path}: ${one}`)
    }
    if (path.endsWith('.js')) {
      for (const [, one] of read(path).matchAll(/(?:\bfetch\(|\bimport\(|\bfrom\s*|new (?:WebSocket|EventSource|Worker)\(|sendBeacon\()\s*["'`]((?:https?:|wss?:)?\/\/[^"'`]+)/g)) found.push(`${path}: ${one}`)
      for (const one of ['googletagmanager', 'google-analytics', 'cloudflareinsights', 'cdn.jsdelivr', 'cdnjs.cloudflare', 'fonts.googleapis', 'unpkg.com']) {
        if (read(path).includes(one)) found.push(`${path}: ${one}`)
      }
    }
  }
  assert.deepEqual(found, [])
})

test('every page says that its host counts visits', () => {
  for (const page of all) {
    assert(words(page.html).includes('Cloudflare hosts it and counts visits with a script of its own.'), `${page.path} does not say it`)
  }
})

test('every page says whose MOLDA is not, and no page of the site’s own writes a long dash', () => {
  for (const page of all) {
    assert(words(page.html).includes('MOLDA is not affiliated with Anthropic.'), `${page.path} does not say it`)
    assert(!words(page.html).includes('—'), `${page.path} has an em dash`)
  }
})
