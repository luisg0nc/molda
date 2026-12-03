import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MAX_ICON_BYTES, startsAsSvg } from '../../shared/svg'
import { checkIcon, iconFiles } from './icon'

let temp: string
let dir: string

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'molda-icon-')))
  dir = join(temp, 'toolkit')
  await mkdir(dir)
})
afterEach(() => rm(temp, { recursive: true, force: true }))

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>\n'

const put = async (path: string, text = SVG): Promise<void> => {
  await mkdir(dirname(join(dir, path)), { recursive: true })
  await writeFile(join(dir, path), text)
}

test('a toolkit that names no icon has none, and nothing to warn about', async () => {
  expect(await checkIcon(dir, undefined)).toEqual({ warnings: [] })
})

test('good files are taken, each by its plain path', async () => {
  for (const path of ['icons/a.svg', 'icons/b.svg']) await put(path)
  const read = await checkIcon(dir, { light: './icons//a.svg', small: { light: 'icons/./b.svg' } })
  expect(read).toEqual({ icon: { light: 'icons/a.svg', small: { light: 'icons/b.svg' } }, warnings: [] })
  expect(iconFiles(read.icon)).toEqual(['icons/a.svg', 'icons/b.svg'])
  expect(iconFiles(undefined)).toEqual([])
})

describe('a file that cannot be an icon is warned about', () => {
  const warned = async (why: string): Promise<void> => {
    expect(await checkIcon(dir, { light: 'a.svg' })).toEqual({ warnings: [`icon.light: a.svg ${why}`] })
  }

  test('one that is not there', () => warned('is not there'))

  test('one of 64 KB, and not one byte under', async () => {
    expect(MAX_ICON_BYTES).toBe(64 * 1024)
    await put('a.svg', SVG.padEnd(MAX_ICON_BYTES - 1, ' '))
    expect((await checkIcon(dir, { light: 'a.svg' })).warnings).toEqual([])
    await put('a.svg', SVG.padEnd(MAX_ICON_BYTES, ' '))
    await warned('is 64 KB or more')
  })

  test('one that does not start as an SVG', async () => {
    await put('a.svg', '<html><svg></svg></html>')
    await warned('does not start as an SVG')
  })

  test('a link that leads out of the folder', async () => {
    await writeFile(join(temp, 'outside.svg'), SVG)
    await symlink(join(temp, 'outside.svg'), join(dir, 'a.svg'))
    await warned("is a link that leads out of the toolkit's folder")
  })

  test('a folder on the way that is a link out', async () => {
    await mkdir(join(temp, 'elsewhere'))
    await writeFile(join(temp, 'elsewhere', 'a.svg'), SVG)
    await symlink(join(temp, 'elsewhere'), join(dir, 'icons'))
    expect((await checkIcon(dir, { light: 'icons/a.svg' })).warnings).toEqual(["icon.light: icons/a.svg is a link that leads out of the toolkit's folder"])
  })

  test('a link that stays inside is followed', async () => {
    await put('real.svg')
    await symlink('real.svg', join(dir, 'a.svg'))
    expect(await checkIcon(dir, { light: 'a.svg' })).toEqual({ icon: { light: 'a.svg' }, warnings: [] })
  })

  test('what is no regular file: a folder, and a pipe, which is never opened', async () => {
    await mkdir(join(dir, 'a.svg'))
    await warned('is not a regular file')
    await rm(join(dir, 'a.svg'), { recursive: true })
    execFileSync('mkfifo', [join(dir, 'a.svg')])
    await warned('is not a regular file')
  })
})

test('a bad small file is left out alone; a bad large one leaves all of the icon out', async () => {
  await put('a.svg')
  await put('s.svg')
  expect(await checkIcon(dir, { light: 'a.svg', small: { light: 'no.svg' } })).toEqual({
    icon: { light: 'a.svg' },
    warnings: ['icon.small.light: no.svg is not there']
  })
  expect(await checkIcon(dir, { light: 'no.svg', small: { light: 's.svg' } })).toEqual({ warnings: ['icon.light: no.svg is not there'] })
})

describe('what starts as an SVG: an svg root, after nothing but a prologue', () => {
  test.each([
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    '<svg/>',
    '<svg>',
    '﻿  \n<svg\n viewBox="0 0 1 1"/>',
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- a <html> in a comment -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg/>',
    '<!DOCTYPE svg [ <!ENTITY a "b"> ]>\n<svg/>'
  ])('%j does', (text) => {
    expect(startsAsSvg(text)).toBe(true)
  })

  test.each([
    '', 'svg', 'x<svg/>', '<html><svg/></html>', '<svgfoo/>', '<SVG/>', '<!-- <svg/>', '<?xml <svg/>', '<!DOCTYPE <svg/>', '<!-- --> text <svg/>', 'export const a = "<svg/>"', '{"a":"<svg/>"}'
  ])('%j does not', (text) => {
    expect(startsAsSvg(text)).toBe(false)
  })
})
