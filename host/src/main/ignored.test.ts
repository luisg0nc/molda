import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ensureIgnored } from './ignored'

const made = (): string => mkdtempSync(join(tmpdir(), 'molda-ignored-'))
const file = (dir: string): string => readFileSync(join(dir, '.molda', '.gitignore'), 'utf8')

it('makes the file with the lines asked for, and nothing beside it', async () => {
  const dir = made()
  try {
    await ensureIgnored(dir, ['thumb.png', 'thumb.json'])
    expect(file(dir)).toBe('thumb.png\nthumb.json\n')
    expect(readdirSync(join(dir, '.molda'))).toEqual(['.gitignore'])
    expect(readdirSync(dir)).toEqual(['.molda'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('adds only the lines that are missing, at the end, and never removes or rewrites what is there', async () => {
  const dir = made()
  try {
    mkdirSync(join(dir, '.molda'))
    writeFileSync(join(dir, '.molda', '.gitignore'), '# mine\n!thumb.png\n  thumb.json  \nviews/')
    await ensureIgnored(dir, ['thumb.png', 'thumb.json', 'exports/'])
    // A line the person wrote to keep a file in git (`!thumb.png`) is their word on it: nothing is added against it.
    expect(file(dir)).toBe('# mine\n!thumb.png\n  thumb.json  \nviews/\nexports/\n')
    // Asked again, it is left as it is: not written at all.
    const before = file(dir)
    await ensureIgnored(dir, ['exports/', 'thumb.png'])
    expect(file(dir)).toBe(before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([
  ['a file outside the project', true],
  ['nothing', false]
])('refuses a .gitignore that is a link to %s, in words, and neither reads through it nor writes', async (_to, there) => {
  const dir = made()
  const outside = made()
  const secret = join(outside, 'secret')
  try {
    if (there) writeFileSync(secret, 'a secret\n')
    mkdirSync(join(dir, '.molda'))
    const link = join(dir, '.molda', '.gitignore')
    symlinkSync(secret, link)
    await expect(ensureIgnored(dir, ['session.json'])).rejects.toThrow(`${link} is a link, not a file of MOLDA's own: MOLDA neither reads nor writes it. Put a real file in its place, or take it away.`)
    // The link is as it was, nothing is beside it, and nothing is made or changed where it leads.
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readdirSync(join(dir, '.molda'))).toEqual(['.gitignore'])
    expect(readdirSync(outside)).toEqual(there ? ['secret'] : [])
    if (there) expect(readFileSync(secret, 'utf8')).toBe('a secret\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

it('loses no line when it is asked twice at once', async () => {
  const dir = made()
  try {
    await Promise.all([ensureIgnored(dir, ['thumb.png', 'thumb.json']), ensureIgnored(dir, ['exports/']), ensureIgnored(dir, ['thumb.png'])])
    expect(file(dir).split('\n').filter(Boolean).sort()).toEqual(['exports/', 'thumb.json', 'thumb.png'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
