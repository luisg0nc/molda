// The host and the SDK know no domain: what a toolkit builds is the toolkit's business. This holds it in the text
// of every source and document under host/src and sdk/src, comments and names of tests included.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const TREES = ['host/src', 'sdk/src']
const CHECKED = /\.(ts|tsx|css|md)$/
const SELF = 'host/src/domain.test.ts'

// Whole words, in any case, each also with a plural `s` or `es`. An underscore is part of a word, so a variable such as TORNO_SESSION is not the word.
const DOMAIN = [
  'kicad', 'build123d', 'b-rep', 'brep', 'pcb', 'schematic', 'footprint', 'netlist',
  // A stem: tessellate, tessellated, tessellation.
  'tessellat\\w*',
  'torno_kernel', 'board\\.py', 'model\\.py',
  // What the solver toolkit works with, and its name.
  'gmsh', 'calculix', 'ccx', 'von mises', 'limite',
  // What the flow toolkit works with, and its name. Stems: aerodynamic, aerodynamics; turbulent, turbulence.
  'tunel', 'openfoam', 'snappyhexmesh', 'blockmesh', 'simplefoam', 'cfd', 'aerodynamic\\w*', 'reynolds', 'turbulen\\w*',
  // The words of toolkits that are not MOLDA's own to name.
  'guia', 'booklet'
]
// The apps MOLDA comes from, named only where their env prefixes are listed (SIBLING_PREFIXES).
const SIBLINGS = ['torno', 'pino']
const SIBLINGS_ALLOWED_IN = 'host/src/shared/app.ts'

/** One line per forbidden word on a line of `text`: `<file>:<line>: <word>`. */
function findings(file: string, text: string): string[] {
  const words = file === SIBLINGS_ALLOWED_IN ? DOMAIN : [...DOMAIN, ...SIBLINGS]
  const forbidden = new RegExp(`\\b(?:${words.join('|')})(?:e?s)?\\b`, 'gi')
  return text.split('\n').flatMap((line, i) => [...line.matchAll(forbidden)].map((m) => `${file}:${i + 1}: ${m[0]}`))
}

/** The checked files of a tree, from the repository root with forward slashes; none for a tree that is not there. */
function filesOf(tree: string): string[] {
  if (!existsSync(join(ROOT, tree))) return []
  return readdirSync(join(ROOT, tree), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && CHECKED.test(entry.name))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'))
}

describe('the guard', () => {
  test('names the file, the line and the word, in any case', () => {
    expect(findings('a.ts', 'ok\n// A KiCad PCB')).toEqual(['a.ts:2: KiCad', 'a.ts:2: PCB'])
  })

  test.each(['build123d', 'B-rep', 'brep', 'schematic', 'footprint', 'netlist', 'tessellate', 'tessellation',
    'torno_kernel', 'board.py', 'model.py', 'torno', 'Pino', 'X-Pino-Session'])('refuses %s', (word) => {
    expect(findings('a.ts', `see ${word} here`)).toHaveLength(1)
  })

  test('names each word of the solver toolkit on a line', () => {
    expect(findings('a.ts', 'gmsh, CalculiX and ccx find von Mises for limite')).toEqual(
      ['gmsh', 'CalculiX', 'ccx', 'von Mises', 'limite'].map((word) => `a.ts:1: ${word}`)
    )
  })

  test.each(['footprints', 'Schematics', 'PCBs', 'netlists', 'breps', 'B-reps', 'KiCads', 'footprintes', 'board.pys', 'pinos'])(
    'refuses the plural %s', (word) => {
      expect(findings('a.ts', `see ${word} here`)).toEqual([`a.ts:1: ${word}`])
    })

  test('names each word of the flow toolkit on a line', () => {
    expect(findings('a.ts', 'tunel runs OpenFOAM: blockMesh, snappyHexMesh and simpleFoam, CFD of aerodynamics, Reynolds and turbulence')).toEqual(
      ['tunel', 'OpenFOAM', 'blockMesh', 'snappyHexMesh', 'simpleFoam', 'CFD', 'aerodynamics', 'Reynolds', 'turbulence'].map((word) => `a.ts:1: ${word}`)
    )
  })

  test.each(['Aerodynamic', 'turbulent', 'tunels'])('refuses %s', (word) => {
    expect(findings('a.ts', `see ${word} here`)).toEqual([`a.ts:1: ${word}`])
  })

  test('takes a word only whole', () => {
    expect(findings('a.ts', 'pinot, tornado, TORNO_SESSION, keyboard.py, boardXpy, data-model.python, tunnel, cfds_x')).toEqual([])
  })

  test('lets shared/app.ts name the sibling apps, and no domain word', () => {
    expect(findings('host/src/shared/app.ts', 'torno and pino, not kicad')).toEqual(['host/src/shared/app.ts:1: kicad'])
    expect(findings('sdk/src/shared/app.ts', 'pino')).toHaveLength(1)
  })
})

// A toolkit's optional check is its own business too. Elsewhere in the host these words are the HTTP server's.
test("the tests of toolkits' checks use neutral words, not those of one toolkit's", () => {
  const files = [...filesOf('host/src/main/toolkits'), 'host/src/renderer/ui/ToolkitsRoom.test.tsx']
  expect(files).toContain('host/src/main/toolkits/readiness.test.ts')
  const found = files.flatMap((file) =>
    readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .flatMap((line, i) => (/\b(?:routers?|routed)\b/i.test(line) ? [`${file}:${i + 1}`] : []))
  )
  expect(found).toEqual([])
})

test('nothing in host/src or sdk/src names a domain', () => {
  const files = TREES.flatMap(filesOf)
  // Fails rather than pass on nothing if the walk ever looks in the wrong place.
  expect(files).toContain(SIBLINGS_ALLOWED_IN)
  const found = files.filter((file) => file !== SELF).flatMap((file) => findings(file, readFileSync(join(ROOT, file), 'utf8')))
  expect(found).toEqual([])
})
