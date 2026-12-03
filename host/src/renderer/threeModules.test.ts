import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { THREE_VERSION } from '@molda/sdk'
import { describe, expect, it } from 'vitest'
import { devFile, servedAt, threeFiles, threeFolder } from './threeModules'

const page = readFileSync(join(__dirname, 'index.html'), 'utf8')
const mapText = /<script type="importmap">([\s\S]*?)<\/script>/.exec(page)?.[1] ?? ''
const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(page)![1]
const scriptPolicy = policy.split(';').find((rule) => rule.trim().startsWith('script-src'))!.trim().split(/\s+/).slice(1)

describe('the page', () => {
  it('maps the two bare names to where the files are put', () => {
    const { imports } = JSON.parse(mapText) as { imports: Record<string, string> }
    expect(imports).toEqual({ three: `./${servedAt('three')}`, 'three/addons/': `./${servedAt('three/addons/')}` })
  })

  it('has the map before its first module script', () => {
    expect(page.indexOf('type="importmap"')).toBeLessThan(page.indexOf('type="module"'))
  })

  it('lets the map in by its hash, and no other script written into the page', () => {
    const hash = `'sha256-${createHash('sha256').update(mapText).digest('base64')}'`
    expect(scriptPolicy).toEqual(["'self'", 'molda-toolkit:', hash])
  })
})

describe('the files', () => {
  const files = threeFiles()
  const names = new Set(files.map((file) => file.to))

  it('are of the three.js the SDK names', () => {
    expect((JSON.parse(readFileSync(join(threeFolder, 'package.json'), 'utf8')) as { version: string }).version).toBe(THREE_VERSION)
  })

  it('hold the module, and every addon at its path', () => {
    expect(names).toContain(servedAt('three'))
    expect(names).toContain(servedAt('three/addons/math/ConvexHull.js'))
    expect(names).toContain(servedAt('three/addons/loaders/GLTFLoader.js'))
  })

  it('hold every file the module imports by a relative path', () => {
    const wanted = new Set([servedAt('three')!])
    for (const to of wanted) {
      const from = files.find((file) => file.to === to)!.from
      for (const [, path] of readFileSync(from, 'utf8').matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
        const next = resolve('/', dirname(to), path).slice(1)
        expect(names).toContain(next)
        wanted.add(next)
      }
    }
    expect(wanted.size).toBeGreaterThan(1)
  })

  it('are all there', () => {
    expect(files.filter((file) => !existsSync(file.from))).toEqual([])
  })
})

describe('what is served', () => {
  it('is nothing for another name of three, which the window cannot resolve', () => {
    for (const name of ['three/examples/jsm/controls/OrbitControls.js', 'three/webgpu', 'three/tsl', 'three/src/Three.js']) {
      expect(servedAt(name)).toBeNull()
    }
  })

  it('is, under the dev server, the very files the build copies, and no other', () => {
    expect(devFile(`/${servedAt('three')}`)).toBe(join(threeFolder, 'build', 'three.module.js'))
    expect(devFile(`/${servedAt('three/addons/math/ConvexHull.js')}?v=1`)).toBe(join(threeFolder, 'examples', 'jsm', 'math', 'ConvexHull.js'))
    expect(devFile('/three/addons/../../package.json')).toBeNull()
    expect(devFile('/main.tsx')).toBeNull()
  })
})
