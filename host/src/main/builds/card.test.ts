import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MAX_PREVIEW_IMAGE_BYTES } from '../../shared/preview'
import { cardProblem } from './card'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>'
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const WORDS = 'Kit answered a card picture that is no PNG or SVG of 1 MiB or less.'
const OUTSIDE = "Kit named a card picture outside the build's folder."

let temp: string
let out: string

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'molda-card-'))
  out = join(temp, 'out')
  mkdirSync(join(out, 'pics'), { recursive: true })
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe("a build's card picture", () => {
  test('is a plain SVG in the folder, answered as a path with /', async () => {
    writeFileSync(join(out, 'pics', 'card.svg'), SVG)
    expect(await cardProblem(out, join(out, 'pics', 'card.svg'), 'Kit')).toEqual({ card: 'pics/card.svg' })
  })

  test('is a plain PNG too', async () => {
    writeFileSync(join(out, 'card.png'), PNG)
    expect(await cardProblem(out, join(out, 'card.png'), 'Kit')).toEqual({ card: 'card.png' })
  })

  test('is one of exactly 1 MiB', async () => {
    writeFileSync(join(out, 'card.svg'), SVG + ' '.repeat(MAX_PREVIEW_IMAGE_BYTES - SVG.length))
    expect(await cardProblem(out, join(out, 'card.svg'), 'Kit')).toEqual({ card: 'card.svg' })
  })

  test.each([
    ['a path outside the folder', () => join(temp, 'card.svg'), OUTSIDE],
    ['the folder itself', () => out, OUTSIDE],
    ['a path that is not whole', () => 'card.svg', OUTSIDE],
    ['a path out of it by its words', () => `${out}/../card.svg`, OUTSIDE]
  ])('%s is refused', async (_what, path, words) => {
    writeFileSync(join(temp, 'card.svg'), SVG)
    expect(await cardProblem(out, path(), 'Kit')).toEqual({ problem: words })
  })

  test('a file in a folder that is a link out is outside it', async () => {
    mkdirSync(join(temp, 'elsewhere'))
    writeFileSync(join(temp, 'elsewhere', 'card.svg'), SVG)
    symlinkSync(join(temp, 'elsewhere'), join(out, 'linked'))
    expect(await cardProblem(out, join(out, 'linked', 'card.svg'), 'Kit')).toEqual({ problem: OUTSIDE })
  })

  test.each([
    ['a link to an SVG', () => { writeFileSync(join(out, 'real.svg'), SVG); symlinkSync(join(out, 'real.svg'), join(out, 'card.svg')) }, 'card.svg'],
    ['a link to an SVG outside', () => { writeFileSync(join(temp, 'real.svg'), SVG); symlinkSync(join(temp, 'real.svg'), join(out, 'card.svg')) }, 'card.svg'],
    ['a directory', () => mkdirSync(join(out, 'card.svg')), 'card.svg'],
    ['a file that is not there', () => {}, 'card.svg'],
    ['an SVG of 1 MiB and a byte', () => writeFileSync(join(out, 'card.svg'), SVG + ' '.repeat(MAX_PREVIEW_IMAGE_BYTES - SVG.length + 1)), 'card.svg'],
    ['PNG bytes in card.svg', () => writeFileSync(join(out, 'card.svg'), PNG), 'card.svg'],
    ['SVG text in card.png', () => writeFileSync(join(out, 'card.png'), SVG), 'card.png'],
    ['a .gif', () => writeFileSync(join(out, 'card.gif'), 'GIF89a'), 'card.gif'],
    ['a capital extension', () => writeFileSync(join(out, 'card.SVG'), SVG), 'card.SVG']
  ])('%s is refused with words', async (_what, make, name) => {
    make()
    expect(await cardProblem(out, join(out, name), 'Kit')).toEqual({ problem: WORDS })
  })
})
