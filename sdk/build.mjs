// Builds what npm gets, at `prepack`: `dist/`, empty first, so nothing a build before left there is packed. Then each
// relative path in it gets its extension. The sources are read by bundlers, which do without one, but tsc copies a path
// as it is written, and plain Node and `moduleResolution: nodenext` find nothing without it.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, 'dist')

rmSync(dist, { recursive: true, force: true })
// `prepack` runs as a package script, whose PATH has the package's own `tsc`.
execFileSync('tsc', ['-p', 'tsconfig.build.json'], { cwd: here, stdio: 'inherit' })

for (const name of readdirSync(dist, { recursive: true })) {
  if (!name.endsWith('.js') && !name.endsWith('.d.ts')) continue
  const file = join(dist, name)
  const written = readFileSync(file, 'utf8').replace(/^((?:import|export)\b[^'"\n]*\bfrom\s+|.*\bimport\()(['"])(\.\.?\/[^'"]+)\2/gm, (whole, before, quote, path) => {
    if (path.endsWith('.js')) return whole
    if (!existsSync(resolve(dirname(file), `${path}.js`))) throw new Error(`${name}: ${path} is no file of dist/`)
    return `${before}${quote}${path}.js${quote}`
  })
  writeFileSync(file, written)
}
