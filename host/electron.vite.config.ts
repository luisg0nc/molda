import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import { threeFolder, threeModules } from './src/renderer/threeModules'

/**
 * The window's bundle carries other people's code without their notices: this writes `third-party-licenses.txt` beside
 * it, each bundled package with its licence, and fails the build for one that has no licence file. `copied` names the
 * folders of the packages whose files are shipped beside the bundle rather than in it.
 */
function thirdPartyLicenses(copied: string[]): Plugin {
  return {
    name: 'third-party-licenses',
    generateBundle() {
      const found = new Map<string, string>()
      // The package's folder: the last node_modules in a module's path, with its scope.
      const bundled = [...this.getModuleIds()].map((id) => /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1])
      for (const folder of [...copied, ...bundled]) {
        if (!folder || !existsSync(join(folder, 'package.json'))) continue
        const { name, version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name: string; version: string }
        const file = readdirSync(folder).find((entry) => /^licen[cs]e/i.test(entry))
        if (!file) this.error(`${name} is bundled and has no licence file`)
        found.set(`${name} ${version}`, readFileSync(join(folder, file), 'utf8').trim())
      }
      const text = [...found].sort(([a], [b]) => a.localeCompare(b)).map(([title, licence]) => `${title}\n\n${licence}\n`)
      this.emitFile({ type: 'asset', fileName: 'third-party-licenses.txt', source: text.join(`\n${'-'.repeat(80)}\n\n`) })
    }
  }
}

// Layout follows electron-vite's convention: src/main, src/preload, src/renderer.
// Dependencies of main and preload are left external (the default), so they load
// from node_modules at run time. The SDK is the exception: it is TypeScript source,
// which Node cannot load, so main's bundle takes it in.
export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: ['@molda/sdk'] },
      rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } }
    }
  },
  preload: {
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } } }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), threeModules(), thirdPartyLicenses([threeFolder])],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } } }
  }
})
