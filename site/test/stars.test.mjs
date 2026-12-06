// The header's link to the repository, and the star count beside it. No test here calls GitHub: the function is given a
// stand-in for `fetch`, and every build is told its count by `MOLDA_SITE_STARS`.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { promisify } from 'node:util'
import { REPOSITORY } from '../src/site.mjs'
import { readStars, repoName, shownStars, stars, STARS_URL, WAIT_MS } from '../src/stars.mjs'
import { pages, root, stayed, tags, words } from './pages.mjs'

const answer = (body, init) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), init)
const never = () => assert.fail('GitHub was asked')

describe('the star count', () => {
  test('is asked of the repository’s public API, with no token', async () => {
    const asked = []
    const found = await readStars({
      env: {},
      fetch: async (...call) => {
        asked.push(call)
        return new Response('{"stargazers_count":12}')
      }
    })
    assert.equal(found, 12)
    assert.equal(asked.length, 1)
    const [url, { headers }] = asked[0]
    assert.equal(url, 'https://api.github.com/repos/luisg0nc/molda')
    assert.equal(STARS_URL, url)
    assert(!Object.keys(headers).some((name) => /authorization|cookie/i.test(name)))
  })

  test('is none at zero', async () => {
    assert.equal(await readStars({ env: {}, fetch: answer({ stargazers_count: 0 }) }), null)
  })

  for (const [name, fetch] of [
    ['an answer that is no success', answer({ stargazers_count: 12 }, { status: 403 })],
    ['an answer that is not JSON', answer('<html>')],
    ['JSON with no count', answer({ message: 'API rate limit exceeded' })],
    ['JSON that is null', answer('null')],
    ['a count that is no number', answer({ stargazers_count: '12' })],
    ['a count that is no whole number', answer({ stargazers_count: 1.5 })],
    ['a count under zero', answer({ stargazers_count: -1 })],
    ['no network', async () => Promise.reject(new TypeError('fetch failed'))]
  ]) {
    test(`is none for ${name}`, async () => {
      assert.equal(await readStars({ env: {}, fetch }), null)
    })
  }

  for (const [name, fetch] of [
    ['an answer', () => new Promise(() => {})],
    ['the answer’s body', async () => ({ ok: true, json: () => new Promise(() => {}) })]
  ]) {
    test(`is none where ${name} takes over 3 s, and the request is aborted`, async (context) => {
      context.mock.timers.enable({ apis: ['setTimeout'] })
      let signal
      let found = 'waiting'
      const reading = readStars({
        env: {},
        fetch: (url, options) => {
          signal = options.signal
          return fetch()
        }
      }).then((one) => (found = one))
      const settled = () => new Promise((done) => setImmediate(done))
      await settled()
      assert.equal(WAIT_MS, 3000)
      context.mock.timers.tick(WAIT_MS - 1)
      await settled()
      assert.deepEqual([found, signal.aborted], ['waiting', false])
      context.mock.timers.tick(1)
      await reading
      assert.deepEqual([found, signal.aborted], [null, true])
    })
  }

  test('MOLDA_SITE_STARS is read first, and GitHub is then not asked', async () => {
    const told = (value) => readStars({ env: { MOLDA_SITE_STARS: value }, fetch: never })
    assert.equal(await told('42'), 42)
    for (const value of ['none', '0', '', '-3', '1.5', 'many']) assert.equal(await told(value), null, `"${value}"`)
  })

  test('is read once, however many pages ask', async () => {
    const before = process.env.MOLDA_SITE_STARS
    process.env.MOLDA_SITE_STARS = '7'
    const first = stars()
    process.env.MOLDA_SITE_STARS = '8'
    try {
      assert.equal(stars(), first)
      assert.equal(await stars(), 7)
    } finally {
      if (before === undefined) delete process.env.MOLDA_SITE_STARS
      else process.env.MOLDA_SITE_STARS = before
    }
  })

  test('is written short, and the link’s name says it in words', () => {
    assert.equal(shownStars(7), '7')
    assert.equal(shownStars(1234), '1,234')
    assert.equal(repoName(null), 'MOLDA on GitHub')
    assert.equal(repoName(1), 'MOLDA on GitHub, 1 star')
    assert.equal(repoName(1234), 'MOLDA on GitHub, 1,234 stars')
  })
})

/** The one link of a page's header to the repository: its tag's attributes, what it holds and the words in it. */
function repoLink(page) {
  const header = page.html.match(/<header class="top"[\s\S]*?<\/header>/)?.[0]
  assert(header, `${page.path} has no header`)
  const links = [...header.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map(([whole]) => whole).filter((whole) => tags(whole)[0].attrs.href === REPOSITORY)
  assert.equal(links.length, 1, `${page.path}'s header has ${links.length} links to the repository`)
  const [link] = links
  return { attrs: tags(link)[0].attrs, html: link, words: words(link) }
}

/** Holds every page of a build to the link, with the count given, or with none for null. */
function holds(built, count) {
  assert(built.length >= 9, `only ${built.length} pages`)
  for (const page of built) {
    const link = repoLink(page)
    assert.equal(link.attrs['aria-label'], repoName(count), page.path)
    assert.equal(link.words, count === null ? '' : shownStars(count), page.path)
    const mark = tags(link.html).find((tag) => tag.name === 'svg')
    assert.equal(mark?.attrs['aria-hidden'], 'true', `${page.path}'s mark is not drawn in the page`)
    assert(/<path\b[^>]*\sd="/.test(link.html), `${page.path}'s mark has no shape`)
  }
}

test('every page of the built site has the link in its header, with the count it was built with', async () => {
  const told = process.env.MOLDA_SITE_STARS
  // Built with no variable, as a deploy is, the count is whatever GitHub said: every page then says the same.
  const shown = told === undefined ? repoLink(stayed()[0]).words.replaceAll(',', '') : null
  const count = told === undefined ? (shown === '' ? null : Number(shown)) : await readStars({ env: process.env, fetch: never })
  holds(stayed(), count)
})

test('a build told a count writes it into every page’s header', { timeout: 180_000 }, async () => {
  // Beside the site's packages, not in the system's temporary folder: Astro renames files into it, which cannot cross
  // from one filesystem to another.
  const cache = join(root, 'site', 'node_modules', '.cache')
  await mkdir(cache, { recursive: true })
  const out = await mkdtemp(join(cache, 'stars-'))
  try {
    await promisify(execFile)(join(root, 'site', 'node_modules', '.bin', 'astro'), ['build', '--outDir', out], {
      cwd: join(root, 'site'),
      env: { ...process.env, MOLDA_SITE_STARS: '1234' },
      maxBuffer: 16 * 1024 * 1024
    })
    const found = await readdir(out, { recursive: true })
    const built = await Promise.all(found.filter((path) => path.endsWith('.html')).map(async (path) => ({ path, html: await readFile(join(out, path), 'utf8') })))
    assert.equal(built.length, pages().length)
    holds(built.filter((page) => !/<meta[^>]+http-equiv="refresh"/i.test(page.html)), 1234)
  } finally {
    await rm(out, { recursive: true, force: true })
  }
})

test('CI builds the site for its checks without asking GitHub, and a deploy’s build still asks', async () => {
  const workflow = await readFile(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(workflow, /- run: pnpm test:site\n +env:\n(?: +#.*\n)* +MOLDA_SITE_STARS: none\n/)
  // A deploy runs `pnpm site`: a count set there, or anywhere in the site's own package.json, would be the one shown.
  const own = await readFile(join(root, 'site', 'package.json'), 'utf8')
  assert(!own.includes('MOLDA_SITE_STARS'), 'site/package.json sets it')
  for (const folder of ['.', 'site']) {
    const { scripts } = JSON.parse(await readFile(join(root, folder, 'package.json'), 'utf8'))
    for (const name of ['site', 'presite', 'build', 'prebuild']) assert(!scripts[name]?.includes('MOLDA_SITE_STARS'), `${folder}'s ${name} sets it`)
  }
})
