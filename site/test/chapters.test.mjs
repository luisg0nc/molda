// The manual's chapters: each toolkit's own, read at build from `toolkits/<id>/manual/`, and the guide.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { EMPTY_LOCK, standingAside, toolkitsMissing } from '../../scripts/lock-words.mjs'
import { dist, headings, read, root, words } from './pages.mjs'

const OURS = ['torno', 'pino', 'limite', 'tunel', 'guia']
const lock = JSON.parse(readFileSync(join(root, 'toolkits.lock.json'), 'utf8'))
const chapterOf = (id) => join(root, 'toolkits', id, 'manual', 'index.md')
// Until the toolkits move out, the lock names none and they are this repository's own folders.
const here = readdirSync(join(root, 'toolkits')).filter((id) => existsSync(chapterOf(id)))
const ids = [...new Set([...OURS, ...Object.keys(lock.toolkits), ...here])].sort()
// With an exactly empty lock, the chapters of those that are not here stand aside, and their tests with them.
const aside = standingAside(root, OURS)
const stands = (id) => (aside?.ids.includes(id) ? aside.why : false)

/** Every heading of a Markdown file is a heading of the page, in the same order. */
function holds(page, markdown) {
  assert(existsSync(join(dist, page)), `${page} is not in the built site: run \`pnpm site\``)
  const html = read(page)
  for (const level of [1, 2, 3]) {
    const drawn = [...html.matchAll(new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)</h${level}>`, 'g'))].map(([, inner]) => words(inner))
    let from = 0
    for (const heading of headings(markdown, level)) {
      const at = drawn.indexOf(heading, from)
      assert(at >= 0, `${page} has no h${level} "${heading}"`)
      from = at + 1
    }
  }
}

/** The chapter's source, which is there: a toolkit that is not here fails with why. */
function chapter(id) {
  const missing = toolkitsMissing(root, [id])
  assert(missing === null, missing)
  assert(existsSync(chapterOf(id)), `toolkits/${id}/manual/index.md is not there`)
  return readFileSync(chapterOf(id), 'utf8')
}

for (const id of ids) {
  test(`${id}: its chapter is a page with each of its headings`, { skip: stands(id) }, () => {
    holds(`${id}/index.html`, chapter(id))
  })

  test(`${id}: its chapter reads without script, its words in the page as built`, { skip: stands(id) }, () => {
    const first = chapter(id).split('\n\n')[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').replace(/\s+/g, ' ')
    assert(words(read(`${id}/index.html`)).includes(first), `${id}: the first paragraph is not in the page`)
  })
}

for (const id of aside?.ids ?? []) {
  test(`${id}: where its chapter stands aside, its address and the Toolkits page say why`, () => {
    const why = `toolkits/${id} is not here, and ${EMPTY_LOCK}.`
    assert(words(read(`${id}/index.html`)).includes(`This chapter was not built: ${why}`), 'the chapter’s page')
    assert(words(read('toolkits/index.html')).includes(`Its version and item kinds are not shown: ${why}`), 'the Toolkits page')
  })
}

test('the guide is a page', () => {
  holds('write-a-toolkit/index.html', readFileSync(join(root, 'docs', 'toolkits.md'), 'utf8'))
})

test('the install page says what docs/manual/install.md says', () => {
  holds('install/index.html', readFileSync(join(root, 'docs', 'manual', 'install.md'), 'utf8').replace(/^# .*$/m, ''))
})
