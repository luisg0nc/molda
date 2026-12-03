// What the home page says as built, before any script has run.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { read, root, words } from './pages.mjs'

const made = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made.json'), 'utf8'))

test('each toolkit has its line, which reads whole', () => {
  const home = words(read('index.html'))
  for (const line of [
    'torno gives Claude the tools to model parts.',
    'pino gives Claude the tools to design circuit boards.',
    'limite lets Claude check whether a part is strong enough.'
  ]) {
    assert(home.includes(line), `the home page does not say "${line}"`)
  }
})

test('the home page quotes the checks as MOLDA said them', () => {
  const home = words(read('index.html'))
  assert(home.includes(made.link.requirement), 'the requirement')
  assert(home.includes(made.link.verdict), 'its verdict')
  assert(home.includes(`factor of ${made.study.factor}`), "the study's factor")
  assert(home.includes(`${made.study.maxMpa} MPa`), "the study's stress")
  assert(/estimate/i.test(home), 'a printed part’s result is an estimate, and the page says so')
})

test('how it works reads from the first sentence to the last with no script', () => {
  const page = words(read('index.html'))
  for (const part of ['A panel for a flight sim', made.link.verdict, '1 waiting for you', '3 entries', 'Open the Brief', 'J1: USB-C or micro USB?', 'box', 'buttons', 'arm']) assert(page.includes(part), part)
})
