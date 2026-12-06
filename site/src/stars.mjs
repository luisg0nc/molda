// The repository's star count, which the header writes beside its link. It is read at build alone: the browser fetches
// nothing. Nothing depends on it: where it cannot be had, or is zero, the link has no number. A number as
// `MOLDA_SITE_STARS` (or `none`) is taken in its place, and GitHub is then not asked: the site's checks do that.
import { REPOSITORY } from './site.mjs'

export const STARS_URL = REPOSITORY.replace('//github.com/', '//api.github.com/repos/')
/** How long the build waits for the answer. */
export const WAIT_MS = 3000

const aCount = (value) => (Number.isSafeInteger(value) && value > 0 ? value : null)

/** The count, or null for none to show. It never rejects. */
export async function readStars({ env = process.env, fetch = globalThis.fetch } = {}) {
  const told = env.MOLDA_SITE_STARS
  if (told !== undefined) return aCount(Number(told))
  const asking = new AbortController()
  let timer
  const late = new Promise((done) => {
    timer = setTimeout(() => {
      asking.abort()
      done(null)
    }, WAIT_MS)
  })
  const asked = async () => {
    const response = await fetch(STARS_URL, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'molda-site' }, signal: asking.signal })
    return response.ok ? aCount((await response.json())?.stargazers_count) : null
  }
  try {
    return await Promise.race([asked().catch(() => null), late])
  } finally {
    clearTimeout(timer)
  }
}

let read
/** The count of this build: read at the first page that asks, and the same for every other. */
export const stars = () => (read ??= readStars())

export const shownStars = (count) => count.toLocaleString('en-US')

/** The link's accessible name. */
export const repoName = (count) => (count === null ? 'MOLDA on GitHub' : `MOLDA on GitHub, ${shownStars(count)} ${count === 1 ? 'star' : 'stars'}`)
