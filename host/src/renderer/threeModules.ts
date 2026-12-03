// One three.js for the window and every toolkit's UI. In the window `three` and `three/addons/<path>` are bare names,
// which the import map in `index.html` leads to the app's own copy: plain ES modules, served from the window's own
// origin beside its page. This is the build's side of it (`electron.vite.config.ts`), and runs in Node: the window
// imports nothing of this file.

import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

export const threeFolder = dirname(dirname(createRequire(__filename).resolve('three')))

const ADDONS = 'three/addons/'
/** The module and what it imports beside it. */
const CORE = ['three.module.js', 'three.core.js']

/** Where the page finds a bare name of three's, from its own folder; null for a name the import map does not have. */
export function servedAt(name: string): string | null {
  if (name === 'three') return `three/${CORE[0]}`
  return name.startsWith(ADDONS) ? name : null
}

/** Every file the two names lead to: where it is, and its path from the page's folder. */
export function threeFiles(): Array<{ from: string; to: string }> {
  const addons = join(threeFolder, 'examples', 'jsm')
  return [
    ...CORE.map((name) => ({ from: join(threeFolder, 'build', name), to: `three/${name}` })),
    ...readdirSync(addons, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const from = join(entry.parentPath, entry.name)
        return { from, to: ADDONS + relative(addons, from).split(sep).join('/') }
      })
  ]
}

let served: Map<string, string> | undefined

/** The file the dev server answers an address with; null for what is none of three's. Only a listed file is one. */
export function devFile(url: string): string | null {
  served ??= new Map(threeFiles().map(({ from, to }) => [`/${to}`, from]))
  return served.get(url.replace(/[?#].*$/, '')) ?? null
}

const TYPES: Record<string, string> = { js: 'text/javascript', json: 'application/json', wasm: 'application/wasm' }

/**
 * Leaves `three` and `three/addons/*` out of the window's bundle, for the import map to resolve, and puts their files
 * beside the page: copied into the build's output, and served as they are by the dev server. Any other name of three's
 * would reach the window as one it cannot resolve, or as a second copy, so it fails the build.
 */
export function threeModules(): Plugin {
  let serving = false
  return {
    name: 'three-modules',
    enforce: 'pre',
    config: () => ({ optimizeDeps: { exclude: ['three'] } }),
    configResolved(config) {
      serving = config.command === 'serve'
    },
    resolveId(source) {
      if (source !== 'three' && !source.startsWith('three/')) return null
      const to = servedAt(source)
      if (to === null) this.error(`${source}: the window has only "three" and "three/addons/<path>"`)
      // The dev server rewrites an import to what it resolves to: the address the import map gives too, so that the
      // app's own source and everyone else's bare name reach one module.
      return serving ? `/${to}` : { id: source, external: true }
    },
    // The dev server also reads ahead what a module imports, by itself. There is nothing for it to do with these: a
    // request for one is answered below, before it gets this far.
    load: (id) => (serving && devFile(id) !== null ? '' : null),
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = devFile(request.url ?? '')
        if (file === null) return next()
        response.setHeader('content-type', TYPES[file.split('.').at(-1)!] ?? 'application/octet-stream')
        response.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const { from, to } of threeFiles()) this.emitFile({ type: 'asset', fileName: to, source: readFileSync(from) })
    }
  }
}
