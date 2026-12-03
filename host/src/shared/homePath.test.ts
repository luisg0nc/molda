import { describe, expect, test } from 'vitest'
import { tildePath, tildeText } from './homePath'

describe('a path as the window shows it', () => {
  test.each([
    ['/people/ana', '~'],
    ['/people/ana/', '~/'],
    ['/people/ana/lamps/desk', '~/lamps/desk'],
    ['/people/anabel/lamps', '/people/anabel/lamps'],
    ['/people/ana.old/lamps', '/people/ana.old/lamps'],
    ['/srv/people/ana/lamps', '/srv/people/ana/lamps'],
    ['lamps/desk', 'lamps/desk'],
    ['https://example.org/people/ana/kit.tgz', 'https://example.org/people/ana/kit.tgz']
  ])('%s reads %s', (path, shown) => {
    expect(tildePath(path, '/people/ana')).toBe(shown)
  })

  test('knows a home by each of its paths, the longest first, with or without a last slash', () => {
    expect(tildePath('/var/people/ana/lamp', ['/people/ana/', '/var/people/ana'])).toBe('~/lamp')
    expect(tildePath('/people/ana/lamp', ['/people/ana/', '/var/people/ana'])).toBe('~/lamp')
  })

  test.each([undefined, '', '/', []])('is as it is with no home to go by: %j', (home) => {
    expect(tildePath('/people/ana/lamp', home)).toBe('/people/ana/lamp')
    expect(tildeText('see /people/ana/lamp', home)).toBe('see /people/ana/lamp')
  })
})

describe('words that name paths', () => {
  test.each([
    ['MOLDA cannot open /people/ana/lamp as a project', 'MOLDA cannot open ~/lamp as a project'],
    ['The shelf at /people/ana cannot be read: EACCES', 'The shelf at ~ cannot be read: EACCES'],
    ['It is in /people/ana.', 'It is in ~.'],
    ["ENOENT: open '/people/ana/a/b'", "ENOENT: open '~/a/b'"],
    ['/people/ana/a and /people/ana/b', '~/a and ~/b'],
    ['(/people/ana): gone', '(~): gone'],
    ['/people/ana-2/lamp stays', '/people/ana-2/lamp stays'],
    ['/people/ana.old stays', '/people/ana.old stays'],
    ['/mnt/people/ana/lamp stays', '/mnt/people/ana/lamp stays']
  ])('%s', (text, shown) => {
    expect(tildeText(text, '/people/ana')).toBe(shown)
  })
})
