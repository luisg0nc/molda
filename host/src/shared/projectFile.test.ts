import { ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { PROJECT_FILE, PROJECT_FORMAT, type ProjectFile, readProjectFile, writeProjectFile } from './projectFile'

const whole: ProjectFile = {
  format: 1,
  name: 'Clock',
  toolkits: ['example'],
  items: [
    { id: 'box', toolkit: 'example', kind: 'note', folder: 'box', frame: { position: [10, 0, -2.5], rotation: [90, 0, 90] }, extra: {} },
    { id: 'lid', toolkit: 'example', kind: 'note', folder: 'lid', frame: ORIGIN, extra: {} }
  ],
  links: [{ id: 'lid-on-box', a: 'lid', b: 'box', says: 'sits on', extra: {} }],
  extra: {}
}

/** The text of a whole file with these keys put over it. */
const text = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ format: 1, name: 'Clock', toolkits: ['example'], items: [], links: [], ...over })

const item = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, toolkit: 'example', kind: 'note', folder: id, ...over
})

/** Reads a text that must read. */
function read(source: string): { file: ProjectFile; problems: string[] } {
  const answer = readProjectFile(source)
  if (!answer.ok) throw new Error(answer.problem)
  return answer
}

/** Why a text does not read. */
function problemOf(source: string): string {
  const answer = readProjectFile(source)
  if (answer.ok) throw new Error('it reads')
  return answer.problem
}

test("the file is molda.json, in format 1", () => {
  expect(PROJECT_FILE).toBe('molda.json')
  expect(PROJECT_FORMAT).toBe(1)
})

describe('writeProjectFile', () => {
  test('writes JSON of two spaces with a newline at the end, and no key of its own for what is unknown', () => {
    const written = writeProjectFile(whole)
    expect(written).toBe(`${JSON.stringify(JSON.parse(written), null, 2)}\n`)
    expect(Object.keys(JSON.parse(written))).toEqual(['format', 'name', 'toolkits', 'items', 'links'])
    expect(Object.keys(JSON.parse(written).items[0])).toEqual(['id', 'toolkit', 'kind', 'folder', 'frame'])
  })

  test('a whole file reads back equal', () => {
    expect(read(writeProjectFile(whole))).toEqual({ ok: true, file: whole, problems: [] })
  })

  test('never lets an unknown key take the place of a known one', () => {
    const written = writeProjectFile({ ...whole, extra: { name: 'Other' }, items: [{ ...whole.items[0], extra: { id: 'other' } }] })
    expect(JSON.parse(written).name).toBe('Clock')
    expect(JSON.parse(written).items[0].id).toBe('box')
  })
})

describe('an item that is a reference', () => {
  test('is the key `reference: true`, read and written back with no change of format', () => {
    const { file, problems } = read(text({ items: [item('rig', { reference: true }), item('lid')] }))
    expect(problems).toEqual([])
    expect(file.items[0].reference).toBe(true)
    expect(file.items[0].extra).toEqual({})
    expect(file.items[1].reference).toBeUndefined()
    const written = JSON.parse(writeProjectFile(file))
    expect(written.format).toBe(1)
    expect(Object.keys(written.items[0])).toEqual(['id', 'toolkit', 'kind', 'folder', 'reference'])
    expect(Object.keys(written.items[1])).toEqual(['id', 'toolkit', 'kind', 'folder'])
    expect(read(writeProjectFile(file)).file).toEqual(file)
  })

  test('is written after the frame, and never as false', () => {
    const placed = { ...whole.items[0], reference: true as const }
    expect(Object.keys(JSON.parse(writeProjectFile({ ...whole, items: [placed] })).items[0])).toEqual(['id', 'toolkit', 'kind', 'folder', 'frame', 'reference'])
    expect(JSON.parse(writeProjectFile(whole)).items[0]).not.toHaveProperty('reference')
  })

  test('a value that is not true is no reference, and is kept as it was, as any unknown key is', () => {
    const { file } = read(text({ items: [item('rig', { reference: false }), item('lid', { reference: 'yes' })] }))
    expect(file.items.map((one) => one.reference)).toEqual([undefined, undefined])
    expect(file.items.map((one) => one.extra)).toEqual([{ reference: false }, { reference: 'yes' }])
    const written = JSON.parse(writeProjectFile(file))
    expect(written.items.map((one: { reference: unknown }) => one.reference)).toEqual([false, 'yes'])
  })
})

describe('readProjectFile', () => {
  test('keeps unknown keys, of the file and of an item, at their level through a write', () => {
    const source = text({ theme: { dark: true }, items: [item('box', { colour: 'red' })] })
    const { file, problems } = read(source)
    expect(problems).toEqual([])
    expect(file.extra).toEqual({ theme: { dark: true } })
    expect(file.items[0].extra).toEqual({ colour: 'red' })
    const again = JSON.parse(writeProjectFile(file))
    expect(again.theme).toEqual({ dark: true })
    expect(again.items[0].colour).toBe('red')
    expect(read(writeProjectFile(file)).file).toEqual(file)
  })

  test('keeps a key named __proto__ as any other', () => {
    const { file } = read('{"format":1,"name":"Clock","toolkits":[],"items":[],"__proto__":{"a":1}}')
    expect(writeProjectFile(file)).toContain('"__proto__": {')
    expect(Object.getPrototypeOf(file.extra)).toBe(Object.prototype)
  })

  test('reads a missing frame as none, an item that is not placed, and links that are not there as none', () => {
    const { file } = read(JSON.stringify({ format: 1, name: 'Clock', toolkits: [], items: [item('box')] }))
    expect(file.items[0].frame).toBeNull()
    expect(file.links).toEqual([])
  })

  test('writes no frame for an item that is not placed, and reads it back so', () => {
    const { file } = read(JSON.stringify({ format: 1, name: 'Clock', toolkits: [], items: [item('box')] }))
    const written = writeProjectFile(file)
    expect(Object.keys(JSON.parse(written).items[0])).toEqual(['id', 'toolkit', 'kind', 'folder'])
    expect(read(written).file).toEqual(file)
  })

  test('says which format it does not know', () => {
    expect(readProjectFile(text({ format: 2 }))).toEqual({ ok: false, problem: 'its format is 2, and this MOLDA reads format 1' })
    expect(problemOf(text({ format: '1' }))).toBe('its format is "1", and this MOLDA reads format 1')
  })

  test('says the format before anything a later one may have changed', () => {
    expect(problemOf('{"format":2,"items":{}}')).toBe('its format is 2, and this MOLDA reads format 1')
    expect(problemOf('{}')).toBe('it has no format, and this MOLDA reads format 1')
  })

  test('says a text is not JSON, in one line', () => {
    const problem = problemOf('{\n  "format": 1,\n  oops\n}')
    expect(problem).toMatch(/^it is not JSON: /)
    expect(problem).not.toContain('\n')
  })

  test.each(['[]', 'null', '3', '"molda"'])('refuses %s, which is no object', (source) => {
    expect(problemOf(source)).toBe('it is not a JSON object')
  })

  test.each<[string, unknown, string]>([
    ['name', undefined, 'name must be a string'],
    ['name', 3, 'name must be a string'],
    ['toolkits', undefined, 'toolkits must be a list of toolkit ids'],
    ['toolkits', ['example', 3], 'toolkits must be a list of toolkit ids'],
    ['items', undefined, 'items must be a list'],
    ['items', {}, 'items must be a list'],
    ['links', {}, 'links must be a list']
  ])('refuses the whole file when %s is %j', (key, value, problem) => {
    expect(problemOf(text({ [key]: value }))).toBe(problem)
  })

  test.each<[string, unknown, string]>([
    ['an id that is none', item('Lid'), 'items[1] is left out: An item\'s id is 1 to 40 small letters, digits and hyphens, a letter first.'],
    ["a view's name as id", item('map'), 'items[1] is left out: "map" is a name MOLDA keeps, so no item or link can have it.'],
    ['the id of an item before it', item('box'), 'items[1] is left out: The id "box" is taken.'],
    ['a folder that is not the id', item('lid', { folder: '../lid' }), 'items[1] is left out: its folder must be its id, "lid".'],
    ['no folder', item('lid', { folder: undefined }), 'items[1] is left out: its folder must be its id, "lid".'],
    ['no id', item('lid', { id: undefined }), 'items[1] is left out: its id must be a string.'],
    ['no toolkit', item('lid', { toolkit: '' }), 'items[1] is left out: its toolkit must be a string that is not empty.'],
    ['no kind', item('lid', { kind: 3 }), 'items[1] is left out: its kind must be a string that is not empty.'],
    ['no object', 'lid', 'items[1] is left out: it is not an object.']
  ])('leaves out an item with %s, says so in one line, and reads the rest', (_what, bad, line) => {
    const { file, problems } = read(text({ items: [item('box'), bad, item('buttons')] }))
    expect(file.items.map((i) => i.id)).toEqual(['box', 'buttons'])
    expect(problems).toEqual([line])
  })

  test.each<[string, unknown]>([
    ['is no object', 3],
    ['has no rotation', { position: [0, 0, 0] }],
    ['has two numbers', { position: [0, 0], rotation: [0, 0, 0] }],
    ['has a word for a number', { position: [0, 0, '0'], rotation: [0, 0, 0] }],
    ['has a key a frame does not have', { position: [0, 0, 0], rotation: [0, 0, 0], scale: 2 }]
  ])('leaves out an item whose frame %s', (_what, frame) => {
    const { file, problems } = read(text({ items: [item('box', { frame }), item('lid')] }))
    expect(file.items.map((i) => i.id)).toEqual(['lid'])
    expect(problems).toEqual(['items[0] is left out: its frame must be a position and a rotation, each three numbers, and nothing else.'])
  })

  test('leaves out a frame with a number too big to be one', () => {
    const source = '{"format":1,"name":"","toolkits":[],"items":[{"id":"box","toolkit":"example","kind":"note","folder":"box","frame":{"position":[1e999,0,0],"rotation":[0,0,0]}}]}'
    expect(read(source).file.items).toEqual([])
  })

  /** A whole file of one item, with `more` as the last of its keys, written as it stands. */
  const withKey = (more: string): string => `{"format":1,"name":"Clock","toolkits":[],"items":[${JSON.stringify(item('box'))}],${more}}`

  test.each<[string, string, string]>([
    ['an integer beyond the safe ones', '"serial":12345678901234567890', 'serial is 12345678901234567890, a number MOLDA would write back as 12345678901234567000.'],
    ['the first integer that is no number', '"serial":9007199254740993', 'serial is 9007199254740993, a number MOLDA would write back as 9007199254740992.'],
    ['more digits than are kept', '"later":{"of":[1,0.1000000000000000000001]}', 'later.of[1] is 0.1000000000000000000001, a number MOLDA would write back as 0.1.'],
    ['one too big to be a number', '"big":-1e999', 'big is -1e999, a number MOLDA would write back as null.'],
    ['one too small to be one', '"small":1e-999', 'small is 1e-999, a number MOLDA would write back as 0.'],
    ['one under a key of other letters', '"a \\"b\\"":9007199254740993', '["a \\"b\\""] is 9007199254740993, a number MOLDA would write back as 9007199254740992.']
  ])('has a problem for %s, which names the field, and keeps the items', (_what, more, line) => {
    const { file, problems } = read(withKey(more))
    expect(problems).toEqual([line])
    expect(file.items.map((i) => i.id)).toEqual(['box'])
  })

  test('names the field of such a number in an item', () => {
    const source = '{"format":1,"name":"","toolkits":[],"items":[{"id":"a","toolkit":"t","kind":"k","folder":"a"},{"id":"b","toolkit":"t","kind":"k","folder":"b","serial":9007199254740993}]}'
    expect(read(source).problems).toEqual(['items[1].serial is 9007199254740993, a number MOLDA would write back as 9007199254740992.'])
  })

  test.each([
    '0', '-0', '-0.0', '1.0', '1.50', '1e3', '1E+3', '100e-2', '0.1', '-2.5e-7', '9007199254740991', '9007199254740992',
    '1e21', '1000000000000000000000', '1.7976931348623157e308', '5e-324', '0e999'
  ])('takes %s, which is the same number after a write', (number) => {
    expect(read(withKey(`"n":${number}`)).problems).toEqual([])
  })

  test('takes digits in a string or a key for what they are', () => {
    expect(read(withKey('"9007199254740993":"9007199254740993 \\" 1e999","s":["\\\\",true,null]')).problems).toEqual([])
  })

  test('names five such numbers, and counts the rest', () => {
    const { problems } = read(withKey(`"n":[${Array(8).fill('9007199254740993').join(',')}]`))
    expect(problems).toHaveLength(6)
    expect(problems[4]).toMatch(/^n\[4\] is /)
    expect(problems[5]).toBe('3 more numbers would not be written back as they are.')
  })

  test('cuts a long number, and a long name, in what it says', () => {
    const [line] = read(withKey(`"${'k'.repeat(500)}":1.${'1'.repeat(100_000)}`)).problems
    expect(line.length).toBeLessThan(250)
  })

  test('reads a long string with many escapes', () => {
    expect(read(withKey(`"s":"${'a\\n'.repeat(1_000_000)}"`)).problems).toEqual([])
  })

  test('gives an id to the first item that is read, not to one that was left out', () => {
    const { file, problems } = read(text({ items: [item('box', { kind: '' }), item('box')] }))
    expect(file.items.map((i) => i.id)).toEqual(['box'])
    expect(problems).toHaveLength(1)
  })
})

describe('links', () => {
  const link = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id, a: 'buttons', b: 'box', says: 'sits in', ...over
  })
  const withLinks = (...links: unknown[]): string => text({ items: [item('box'), item('buttons')], links })

  test('a file with links writes back the same text, with the unknown keys of a link kept', () => {
    const source = `${JSON.stringify(
      { format: 1, name: 'Clock', toolkits: [], items: [item('box'), item('buttons')], links: [link('buttons-in-box', { colour: 'red' })] },
      null,
      2
    )}\n`
    const { file, problems } = read(source)
    expect(problems).toEqual([])
    expect(file.links).toEqual([{ id: 'buttons-in-box', a: 'buttons', b: 'box', says: 'sits in', extra: { colour: 'red' } }])
    expect(writeProjectFile(file)).toBe(source)
  })

  test('writes the keys MOLDA knows first, and never lets an unknown one take the place of one', () => {
    const written = writeProjectFile({ ...whole, links: [{ ...whole.links[0], extra: { says: 'other' } }] })
    expect(Object.keys(JSON.parse(written).links[0])).toEqual(['id', 'a', 'b', 'says'])
    expect(JSON.parse(written).links[0].says).toBe('sits on')
  })

  test.each(['person', 'agent'])('reads who made a link, %s, and writes it back after its words', (by) => {
    const source = `${JSON.stringify(
      { format: 1, name: 'Clock', toolkits: [], items: [item('box'), item('buttons')], links: [link('buttons-in-box', { by, colour: 'red' })] },
      null,
      2
    )}\n`
    const { file, problems } = read(source)
    expect(problems).toEqual([])
    expect(file.links).toEqual([{ id: 'buttons-in-box', a: 'buttons', b: 'box', says: 'sits in', by, extra: { colour: 'red' } }])
    expect(writeProjectFile(file)).toBe(source)
  })

  test('reads a link that says nobody made it, and writes none', () => {
    const { file, problems } = read(withLinks(link('buttons-in-box')))
    expect(problems).toEqual([])
    expect(file.links[0]).not.toHaveProperty('by')
    expect(JSON.parse(writeProjectFile(file)).links[0]).not.toHaveProperty('by')
  })

  test.each<[string, unknown]>([
    ['a newer maker', 'toolkit'],
    ['a maker of nothing', ''],
    ['null', null],
    ['an object', { person: true }]
  ])('leaves out a link made by %s, as any link it cannot read, so that no write drops it', (_what, by) => {
    const { file, problems } = read(withLinks(link('first'), link('x', { by }), link('last')))
    expect(file.links.map((one) => one.id)).toEqual(['first', 'last'])
    expect(problems).toEqual(['links[1] is left out: its by must be "person" or "agent".'])
  })

  test.each([
    ['a', { a: 'gone' }],
    ['b', { b: 'gone' }]
  ])('reads and keeps a link whose %s is not among the items', (_end, over) => {
    const { file, problems } = read(withLinks(link('buttons-in-box', over)))
    expect(problems).toEqual([])
    expect(file.links).toMatchObject([over])
  })

  const ID_IS = "A link's id is 1 to 40 small letters, digits and hyphens, a letter first."
  const SAYS_IS = 'A link says what one item does to the other in 1 to 40 characters on one line.'

  test.each<[string, unknown, string]>([
    ['no object', 'buttons', 'it is not an object.'],
    ['no id', link('x', { id: undefined }), 'its id must be a string.'],
    ['an id that is none', link('Buttons'), ID_IS],
    ["a view's name as id", link('map'), '"map" is a name MOLDA keeps, so no item or link can have it.'],
    ['assembly as id', link('assembly'), '"assembly" is a name MOLDA keeps, so no item or link can have it.'],
    ['scene as id', link('scene'), '"scene" is a name MOLDA keeps, so no item or link can have it.'],
    ['builds as id', link('builds'), '"builds" is a name MOLDA keeps, so no item or link can have it.'],
    ['the id of a link before it', link('first'), 'The id "first" is taken.'],
    ["an item's id", link('box'), '"box" is the id of an item.'],
    ['no a', link('x', { a: undefined }), "its a must be an item's id."],
    ['a b that is no id', link('x', { b: 'No Box' }), "its b must be an item's id."],
    ['one item at both ends', link('x', { a: 'box' }), 'its a and b must be two items, and both are "box".'],
    ['no says', link('x', { says: undefined }), SAYS_IS],
    // A link has words: one is made only once the person has typed them.
    ['a says of nothing', link('x', { says: '' }), SAYS_IS],
    ['a says of blanks', link('x', { says: '  ' }), SAYS_IS],
    ['a says of 41 characters', link('x', { says: 'a'.repeat(41) }), SAYS_IS],
    ['a says of two lines', link('x', { says: 'sits\nin' }), SAYS_IS]
  ])('leaves out a link with %s, says so in one line, and reads the rest', (_what, bad, why) => {
    const { file, problems } = read(withLinks(link('first'), bad, link('last')))
    expect(file.links.map((one) => one.id)).toEqual(['first', 'last'])
    expect(problems).toEqual([`links[1] is left out: ${why}`])
  })

  test('gives an id to the first link that is read, not to one that was left out', () => {
    const { file, problems } = read(withLinks(link('x', { says: '' }), link('x')))
    expect(file.links.map((one) => one.id)).toEqual(['x'])
    expect(problems).toHaveLength(1)
  })
})
