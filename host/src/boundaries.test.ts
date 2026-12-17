// A toolkit may live in a repository of its own, so nothing under host/ is written against a toolkit's source. A spec
// may use a toolkit at runtime alone: by running the built app with it, running its stand-in engine as a process, or
// reading the files of its fixtures.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const NOT_OURS = new Set(['node_modules', 'out', 'dist', 'test-results', 'playwright-report'])

/** What a source imports: of `from`, a bare `import`, `import()` and `require()`. */
const IMPORTS = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"\n]+)['"]/gm

/** The imports of a file, by its path from the root, that lead into a toolkit's folder. */
function intoToolkits(file: string, text: string): string[] {
  return [...text.matchAll(IMPORTS)]
    .map((found) => found[1]!)
    .filter((named) => named.startsWith('.') && relative(ROOT, resolve(ROOT, dirname(file), named)).split(sep)[0] === 'toolkits')
    .map((named) => `${file}: ${named}`)
}

function sources(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`
    if (entry.isDirectory()) return NOT_OURS.has(entry.name) ? [] : sources(path)
    return SOURCE.test(entry.name) ? [path] : []
  })
}

describe('the guard', () => {
  test.each([
    "import { read } from '../../toolkits/some/ui/read'",
    "import type { Sheet } from '../../toolkits/some/ui/read'",
    "export * from '../../toolkits/some/ui/read'",
    "import '../../toolkits/some/ui/read'",
    "const read = await import('../../toolkits/some/ui/read')",
    "const read = require('../../toolkits/some/ui/read')",
    "import {\n  read\n} from '../../toolkits/some/ui/read'"
  ])('finds %j', (text) => {
    expect(intoToolkits('host/e2e/a.spec.ts', text)).toEqual(['host/e2e/a.spec.ts: ../../toolkits/some/ui/read'])
  })

  test("lets a path be said, and the host's own folder of the same name be imported", () => {
    expect(intoToolkits('host/e2e/a.spec.ts', "const ENGINE = resolve(__dirname, '../../toolkits/some/test/fake.mjs')")).toEqual([])
    expect(intoToolkits('host/src/main/a.ts', "import { Loader } from './toolkits/loader'")).toEqual([])
  })
})

test("nothing under host/ imports a toolkit's source", () => {
  const files = sources('host')
  // Fails rather than pass on nothing if the walk ever looks in the wrong place.
  expect(files).toContain('host/e2e/helpers.ts')
  // This file's own samples aside.
  const others = files.filter((file) => file !== 'host/src/boundaries.test.ts')
  expect(others.flatMap((file) => intoToolkits(file, readFileSync(join(ROOT, file), 'utf8')))).toEqual([])
})

/** The files that one import could mean on a disk where capitals make no difference, as a Mac's: their paths with no extension. */
function oneNameOnAMac(files: readonly string[]): string[][] {
  const named = new Map<string, string[]>()
  for (const file of files) {
    const name = file.replace(SOURCE, '').toLowerCase()
    named.set(name, [...(named.get(name) ?? []), file])
  }
  return [...named.values()].filter((all) => all.length > 1)
}

test('no two sources have names that differ by capitals alone: on a Mac an import of one finds the other', () => {
  expect(oneNameOnAMac(['a/Ruler.tsx', 'a/ruler.ts', 'a/ruler.test.ts', 'b/ruler.ts'])).toEqual([['a/Ruler.tsx', 'a/ruler.ts']])
  expect(oneNameOnAMac([...sources('host'), ...sources('sdk'), ...sources('toolkits/example')])).toEqual([])
})
