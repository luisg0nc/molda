import { describe, expect, it } from 'vitest'
import { displayNameProblem, folderName, shownName, MAX_PDF_BYTES, MAX_PHOTO_BYTES, PDF_FORMATS, projectNameProblem, referenceFiles, proposedName } from './projectName'

describe('projectNameProblem', () => {
  it('accepts letters, digits, dash and underscore', () => {
    for (const name of ['blinky', 'usb-c-breakout', 'Sensor_Node_v2', '3d-probe', 'a', 'x'.repeat(64)]) {
      expect(projectNameProblem(name, [])).toBeNull()
    }
  })

  it('refuses a dot anywhere in a name', () => {
    for (const name of ['sensor.v2', 'a.b', 'clip.']) expect(projectNameProblem(name, []), name).toMatch(/letters, digits, `-` and `_`/)
  })

  it('refuses an empty name, one that is too long, and one that starts with a dot, dash or underscore', () => {
    expect(projectNameProblem('', [])).toMatch(/name/i)
    expect(projectNameProblem('x'.repeat(65), [])).toMatch(/64/)
    for (const name of ['.hidden', '-x', '_x', '..']) expect(projectNameProblem(name, [])).not.toBeNull()
  })

  it('refuses a slash, a backslash, a space, `..` inside a path, unicode lookalikes and control characters', () => {
    for (const name of ['a/b', 'a\\b', '../x', 'a b', 'a/../b', 'café', 'аpple', 'a\u0000b', 'a\nb', ' a', 'a ']) {
      expect(projectNameProblem(name, []), JSON.stringify(name)).not.toBeNull()
    }
  })

  it('refuses a folder that is there, in any case', () => {
    expect(projectNameProblem('clip', ['clip'])).toBe('A folder `clip` is there already.')
    expect(projectNameProblem('blinky', ['Blinky'])).toBe('A folder `Blinky` is there already.')
    expect(projectNameProblem('other', ['clip'])).toBeNull()
    expect(projectNameProblem('usb-c', ['usb_c'])).toBeNull()
  })
})

it('has one cap for a photo, which main and the window both hold a file to', () => {
  expect(MAX_PHOTO_BYTES).toBe(25 * 1024 * 1024)
})

describe('referenceFiles', () => {
  it('keeps each file its own name, safe, lower-case ending, and numbers a name taken in any case', () => {
    expect(referenceFiles(['/a/Data Sheet.PDF', '/b/data sheet.pdf', '/c/DATA_SHEET.pdf', '/d/noending'], PDF_FORMATS)).toEqual([
      'reference/Data_Sheet.pdf',
      'reference/data_sheet-2.pdf',
      'reference/DATA_SHEET-3.pdf',
      'reference/noending.pdf'
    ])
  })

  it('holds a PDF to 25 MB', () => {
    expect(MAX_PDF_BYTES).toBe(25 * 1024 * 1024)
  })
})

describe('the name proposed for a new project', () => {
  it.each([
    ['A lamp for the desk', 'a-lamp-for'],
    ['  Lâmpada, de mesa!  ', 'lampada-de-mesa'],
    ['!!! ??? ', 'project'],
    ['', 'project'],
    ['3 hooks', '3-hooks'],
    ['x'.repeat(100), 'x'.repeat(40)]
  ])('from %j is %j', (words, name) => {
    expect(proposedName(words)).toBe(name)
    expect(projectNameProblem(proposedName(words), [])).toBeNull()
  })
})

describe('the name a project is shown by', () => {
  it('may have what a folder name may not: spaces, dots, other letters', () => {
    for (const name of ['Candeeiro da sala', 'v2.1 (final)', 'Café', 'x'.repeat(64)]) expect(displayNameProblem(name)).toBeNull()
  })

  it('is not empty, not over 64 characters, and one line', () => {
    expect(displayNameProblem('')).toBe('Give the project a name.')
    expect(displayNameProblem('   ')).toBe('Give the project a name.')
    expect(displayNameProblem('x'.repeat(65))).toBe('A name is at most 64 characters.')
    for (const name of ['two\nlines', 'a\tb', 'a\u2028b', 'a\u0000']) expect(displayNameProblem(name)).toBe('A name is one line.')
  })

  it("is what molda.json says, on one line and cut at 64, and the folder's name where it says none", () => {
    expect(folderName('/work/x/lamp')).toBe('lamp')
    expect(folderName('C:\\work\\lamp')).toBe('lamp')
    expect(folderName('/')).toBe('/')
    expect(shownName('Desk lamp', '/work/x/lamp')).toBe('Desk lamp')
    expect(shownName('  Desk\n\tlamp ', '/work/x/lamp')).toBe('Desk lamp')
    expect(shownName('x'.repeat(200), '/work/x/lamp')).toBe('x'.repeat(64))
    for (const none of [undefined, '', '  \n ']) expect(shownName(none, '/work/x/lamp')).toBe('lamp')
  })
})
