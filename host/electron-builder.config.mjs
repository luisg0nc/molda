// How electron-builder makes the package of the platform it runs on, Linux's or the Mac's: `pnpm package` from the
// repository's root, which fetches the toolkits of the lock and uv, and builds, before it. JavaScript, so that it reads
// the lock. What comes out is held by `package.test.ts` on Linux and by `package.mac.test.ts` on a Mac.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EMPTY_LOCK } from '../scripts/lock-words.mjs'

// The window's class: `WM_CLASS` of `src/shared/app.ts`, which this file cannot import. `host/package.json`'s
// `desktopName` and `build/molda.desktop` hold it too; the test holds them all equal.
const wmClass = 'molda'

const lock = JSON.parse(readFileSync(new URL('../toolkits.lock.json', import.meta.url), 'utf8'))

/** The toolkits that go in the package, each without the tests that came with it and the fetch's own note. */
export const toolkitResources = (ids) =>
  ids.map((id) => ({ from: `../toolkits/${id}`, to: `toolkits/${id}`, filter: ['**/*', '!test/**', '!.lock-entry.json'] }))

const ids = Object.keys(lock.toolkits)

/** electron-builder only warns about a folder that is not there, and the package would go out without the toolkit. */
function toolkitsAreThere() {
  if (ids.length === 0) throw new Error(`${EMPTY_LOCK}, so the package would carry none. Fill the lock before making a package.`)
  for (const id of ids) {
    if (!existsSync(new URL(`../toolkits/${id}/toolkit.json`, import.meta.url))) {
      throw new Error(`toolkits/${id} is in toolkits.lock.json and is not there: run pnpm install`)
    }
  }
  if (!existsSync(new URL('./build/bin/uv', import.meta.url))) throw new Error('build/bin/uv is not there: run node scripts/fetch-uv.mjs')
}

/**
 * Puts `molda.desktop` into the tar.gz, beside the binary. Not by `extraFiles`: the AppImage is made from the same
 * unpacked folder, where a file of that name would take the place of the AppImage's own desktop entry.
 */
function addDesktopFile(archive) {
  // The folder electron-builder puts everything under, in a tar.gz: the file's name without its ending.
  const top = basename(archive, '.tar.gz')
  const work = mkdtempSync(join(tmpdir(), 'molda-tar-'))
  try {
    const tar = join(work, 'package.tar')
    writeFileSync(tar, execFileSync('gzip', ['-dc', archive], { maxBuffer: 2 ** 30 }))
    const from = fileURLToPath(new URL('./build/', import.meta.url))
    execFileSync('tar', ['-rf', tar, '--owner=0', '--group=0', '--mode=0644', `--transform=s,^,${top}/,`, '-C', from, 'molda.desktop'])
    writeFileSync(archive, execFileSync('gzip', ['-9nc', tar], { maxBuffer: 2 ** 30 }))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export default {
  appId: 'me.luisg.molda',
  productName: 'MOLDA',
  directories: { output: 'dist-package', buildResources: 'build' },
  // The main bundle takes the SDK in (`electron.vite.config.ts`), so its source is not carried beside it.
  files: ['out/**', 'package.json', '!**/node_modules/@molda/**'],
  asar: true,
  // No dependency has native code of its own to build again.
  npmRebuild: false,
  extraResources: [
    ...toolkitResources(ids),
    { from: 'build/bin/uv', to: 'bin/uv' },
    // The window's icon (`windowIconFile` of `src/main/paths.ts`), and what the licences ask to go with the program.
    { from: 'src/assets/icon.png', to: 'icon.png' },
    { from: '../LICENSE', to: 'LICENSE' },
    { from: '../NOTICE', to: 'NOTICE' }
  ],
  linux: {
    executableName: 'molda',
    target: [
      { target: 'AppImage', arch: ['x64'] },
      { target: 'tar.gz', arch: ['x64'] }
    ],
    category: 'Development;Engineering',
    icon: 'build/icons',
    // None. electron-builder would otherwise have the AppImage's desktop entry run with `--no-sandbox`.
    executableArgs: [],
    // `Comment` is the description in `package.json`.
    desktop: { entry: { Name: 'MOLDA', StartupWMClass: wmClass } }
  },
  mac: {
    target: [
      { target: 'dmg', arch: ['arm64'] },
      { target: 'zip', arch: ['arm64'] }
    ],
    category: 'public.app-category.developer-tools',
    // The least macOS Electron 44 runs on: Ventura, as its README and its own `Info.plist` say.
    minimumSystemVersion: '13.0',
    icon: 'build/icon.icns',
    // Ad hoc: there is no Apple Developer Program. electron-builder signs nothing in a pull request's run unless
    // `CSC_FOR_PULL_REQUEST` is true, as `macos.yml` says.
    identity: '-',
    hardenedRuntime: false,
    notarize: false,
    // The bundle holds uv's pinned bytes: signing it again would change them. It comes signed by its makers. Regular
    // expressions over each file's whole path.
    signIgnore: ['/MOLDA\\.app/Contents/Resources/bin/uv$'],
    artifactName: 'MOLDA-${version}-arm64.${ext}'
  },
  // Linux's names: the Mac's block has its own.
  artifactName: 'MOLDA-${version}-x86_64.${ext}',
  publish: null,
  // The AppImage's runtime that is linked statically, which needs no libfuse2 on the person's computer. It mounts with
  // their `fusermount3` or `fusermount`. electron-builder pins its download by SHA-256, and calls these versions betas.
  toolsets: { appimage: '1.0.3' },
  electronLanguages: ['en-US'],
  beforePack: toolkitsAreThere,
  afterAllArtifactBuild: ({ artifactPaths }) => {
    for (const path of artifactPaths) if (path.endsWith('.tar.gz')) addDesktopFile(path)
    return []
  }
}
