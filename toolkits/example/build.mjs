// Bundles the toolkit's two modules, each into one file with what it imports inside it: `dist/main.js`, which runs in
// the app's main process, and `dist/ui.js`, which runs in its window. Each has to be one file: when the app reloads a
// toolkit, only that file is read again. And writes `dist/assets/`, what the scene draws of a note: in `dist/`, so
// that a packed toolkit has them.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { noteAssets } from './noteAssets.mjs'

const assets = new URL('dist/assets/', import.meta.url)
const { glb, refs, apart } = noteAssets()
mkdirSync(assets, { recursive: true })
writeFileSync(new URL('note.glb', assets), glb)
writeFileSync(new URL('note-apart.glb', assets), apart)
writeFileSync(new URL('note.refs.json', assets), refs)

// The scene tools' icons go in `dist/` too: the manifest does not name them, and a packed toolkit holds of its own
// folders only `dist/`, `engine/` and what the manifest names.
cpSync(new URL('icons/', import.meta.url), new URL('dist/icons/', import.meta.url), { recursive: true })

const shared = {
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  bundle: true,
  format: 'esm',
  logLevel: 'warning'
}

await build({ ...shared, entryPoints: ['main/index.ts'], outfile: 'dist/main.js', platform: 'node', target: 'node22' })

// three.js and its addons are never bundled: in the window their bare names are the app's own copy. No other name of
// three's resolves there.
const external = ['three', 'three/addons/*']
await build({ ...shared, entryPoints: ['ui/index.ts'], outfile: 'dist/ui.js', platform: 'browser', target: 'es2023', external })
