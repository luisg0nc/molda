// A second reporter of the site's tests: at the run's end, one line of the chapters that stood aside for an empty lock
// and the tests that were not run, in the log and in the CI job's summary. With every chapter built it says nothing.
import { standingAside, siteAsideLine, summarise } from '../../scripts/lock-words.mjs'
import { root } from './pages.mjs'

export default async function* aside(events) {
  const reasons = []
  for await (const { type, data } of events) {
    if ((type === 'test:pass' || type === 'test:fail') && typeof data.skip === 'string') reasons.push(data.skip)
  }
  const line = siteAsideLine(reasons, standingAside(root, ['torno', 'pino', 'limite', 'tunel', 'guia'])?.ids ?? [])
  const said = []
  summarise(line, process.env, (one) => said.push(one))
  for (const one of said) yield `${one}\n`
}
