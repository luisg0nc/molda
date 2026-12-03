// scripts/molda, run as a person runs it, with a HOME of its own. What it would build or start is only ever run
// against a made-up repository beside a copy of it.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { APP } from './shared/app'

const scripts = resolve(__dirname, '../../scripts')
const script = join(scripts, 'molda')
const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function temp(label: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `molda-launcher-${label}-`)))
  made.push(dir)
  return dir
}

/** With a HOME of its own, so that nothing of the person's is read or written whatever the script does. */
function run(args: string[], env: Record<string, string> = {}, cwd?: string) {
  const home = temp('home')
  const result = spawnSync('sh', [script, ...args], { encoding: 'utf8', cwd, env: { PATH: process.env.PATH ?? '', HOME: home, ...env } })
  return { ...result, home }
}

it('names the app as shared/app.ts does, in one place', () => {
  const text = readFileSync(script, 'utf8')
  expect(text).toMatch(new RegExp(`^app_name=${APP.name}$`, 'm'))
  expect(text.match(/^app_name=/gm)).toHaveLength(1)
})

it('can be run by its path', () => {
  expect(statSync(script).mode & 0o111).toBe(0o111)
})

it('says the command it would start, with a platform only when one is asked for, and starts nothing', () => {
  const plain = run(['--print-command'])
  expect(plain.status).toBe(0)
  const lines = plain.stdout.trim().split('\n')
  expect(lines[0].endsWith('/host/node_modules/.bin/electron')).toBe(true)
  expect(lines[1].endsWith('/host')).toBe(true)
  expect(lines).toHaveLength(2)
  for (const platform of ['wayland', 'x11']) {
    expect(run(['--print-command'], { MOLDA_OZONE: platform }).stdout.trim().split('\n').at(-1)).toBe(`--ozone-platform=${platform}`)
  }
  // Never with the test switch, whatever is asked.
  expect(run(['--print-command'], { MOLDA_OZONE: 'wayland', MOLDA_TEST: '1' }).stdout).not.toContain('ozone')
  // Nothing was installed, built or written for the asking.
  expect(readdirSync(plain.home)).toEqual([])
})

it('refuses the headless platform, and any other it does not know, before it does anything', () => {
  for (const value of ['headless', 'drm']) {
    const refused = run(['--print-command'], { MOLDA_OZONE: value })
    expect([value, refused.status, refused.stdout]).toEqual([value, 2, ''])
    expect(refused.stderr).toContain('MOLDA_OZONE must be wayland or x11 (headless is not supported')
  }
  expect(run(['--print-command'], { MOLDA_OZONE: '' }).status).toBe(0)
})

it('says how it is used, whatever platform is asked for: the help is where the variable is explained', () => {
  const help = run(['--help'], { MOLDA_OZONE: 'headless' })
  expect(help.status).toBe(0)
  for (const word of ['usage: molda [folder]', '--print-command', 'MOLDA_OZONE']) expect(help.stdout).toContain(word)
  expect(execFileSync('sh', [script, '-h'], { encoding: 'utf8' })).toContain('usage: molda [folder]')
})

it('refuses a folder that is none, more than one argument, and an option it does not know', () => {
  const home = temp('refusals')
  const missing = run(['--print-command', join(home, 'nowhere')])
  expect([missing.status, missing.stdout]).toEqual([2, ''])
  expect(missing.stderr).toContain('not a folder')
  expect(run(['--print-command', home, home]).status).toBe(2)
  const unknown = run(['--nope'])
  expect(unknown.status).toBe(2)
  expect(unknown.stderr).toContain('unknown option: --nope')
})

it('passes a folder with spaces, unicode or a leading dash to the app as MOLDA_PROJECT, and says so first', () => {
  const root = temp('folders')
  const plain = run(['--print-command']).stdout
  expect(plain).not.toContain('MOLDA_PROJECT')
  for (const name of ['my lamp', 'candeeiro-ção', '-dash']) {
    mkdirSync(join(root, name))
    const whole = run(['--print-command', '--', join(root, name)])
    expect([name, whole.status, whole.stdout]).toEqual([name, 0, `MOLDA_PROJECT=${join(root, name)}\n${plain}`])
    expect(run(['--print-command', '--', name], {}, root).stdout.split('\n')[0]).toBe(`MOLDA_PROJECT=${join(root, name)}`)
  }
})

it('writes the start of Electron once: what it prints is what it starts', () => {
  expect(readFileSync(script, 'utf8').match(/node_modules\/\.bin\/electron/g)).toHaveLength(1)
})

/**
 * A repository of its own beside a copy of the launcher: a source or two, the build's files, `node_modules`, an
 * Electron that only says it was started and with what, and a `pnpm` that only says it built (and writes the build's
 * files). The launcher is run against that, never against this repository's `host/out`.
 */
function fakeRepository() {
  const root = temp('repo')
  cpSync(scripts, join(root, 'scripts'), { recursive: true })
  const host = join(root, 'host')
  const write = (path: string, text: string, mode?: number): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
    if (mode !== undefined) chmodSync(join(root, path), mode)
  }
  write('host/src/main/index.ts', 'export const a = 1\n')
  write('host/src/renderer/ui/Thing.tsx', 'export const b = 2\n')
  write('host/package.json', '{}\n')
  write('host/electron.vite.config.ts', 'export default {}\n')
  write('host/tsconfig.json', '{}\n')
  write('sdk/src/index.ts', 'export const c = 3\n')
  write('sdk/package.json', '{}\n')
  write('toolkits/sample/main/index.ts', 'export const d = 4\n')
  write('toolkits/sample/toolkit.json', '{}\n')
  write('toolkits/sample/build.mjs', '// builds it\n')
  mkdirSync(join(root, 'toolkits/sample/node_modules'), { recursive: true })
  write('pnpm-lock.yaml', 'lockfileVersion: 9\n')
  mkdirSync(join(root, 'node_modules'), { recursive: true })
  write('host/node_modules/.bin/electron', `#!/bin/sh\necho "$1|\${MOLDA_PROJECT-}" >> '${join(root, 'started.log')}'\n`, 0o755)
  // `pnpm build`: says it built, then writes what a build writes. FAIL in bin/ makes it fail; EDIT names a source it
  // changes while it runs, as a person saving during a build would.
  write(
    'bin/pnpm',
    `#!/bin/sh\necho "$*" >> '${join(root, 'built.log')}'\n` +
      `[ ! -f '${join(root, 'bin/EDIT')}' ] || echo '// saved during the build' >> "$(cat '${join(root, 'bin/EDIT')}')"\n` +
      `[ ! -f '${join(root, 'bin/FAIL')}' ] || exit 1\n` +
      `[ "$1" != install ] || { mkdir -p '${join(root, 'toolkits/sample/node_modules')}'; exit 0; }\n` +
      `mkdir -p '${join(root, 'toolkits/sample/dist')}' && touch '${join(root, 'toolkits/sample/dist/main.js')}'\n` +
      `cd '${host}' && mkdir -p out/main out/preload out/renderer && touch out/main/index.js out/preload/index.js out/renderer/index.html\n`,
    0o755
  )
  const log = (name: string): string[] => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8').split('\n').filter(Boolean) : [])
  const start = (args: string[] = []) => {
    const before = log('built.log').length
    const env = { PATH: `${join(root, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: join(root, 'home') }
    const result = spawnSync('sh', [join(root, 'scripts', 'molda'), ...args], { encoding: 'utf8', env })
    const ran = log('built.log').slice(before)
    return { status: result.status, stderr: result.stderr, built: ran.includes('build'), installed: ran.includes('install') }
  }
  return { root, host, write, start, started: () => log('started.log') }
}

it('builds, then starts Electron on host/ with the folder in the environment', () => {
  const repo = fakeRepository()
  mkdirSync(join(repo.root, 'lamp'))
  expect(repo.start([join(repo.root, 'lamp')])).toMatchObject({ status: 0, built: true })
  expect(repo.started()).toEqual([`${repo.host}|${join(repo.root, 'lamp')}`])
})

it('builds again when what a source says changes, and not when only its time does', () => {
  const repo = fakeRepository()
  expect(repo.start()).toMatchObject({ status: 0, built: true })
  // The stamp is what the sources hold, not a time.
  expect(readFileSync(join(repo.host, 'out', '.built'), 'utf8')).toMatch(/^[0-9a-f]{64}\n$/)
  expect(repo.start().built).toBe(false)
  const later = new Date(Date.now() + 60_000)
  for (const source of ['host/src/main/index.ts', 'host/package.json', 'pnpm-lock.yaml']) utimesSync(join(repo.root, source), later, later)
  expect(repo.start().built).toBe(false)
  // What a source says, in each place the build reads.
  for (const source of ['host/src/renderer/ui/Thing.tsx', 'host/package.json', 'host/electron.vite.config.ts', 'host/tsconfig.json', 'pnpm-lock.yaml']) {
    repo.write(source, '// changed\n')
    expect([source, repo.start().built]).toEqual([source, true])
    expect([source, repo.start().built]).toEqual([source, false])
  }
  // A test is not built.
  repo.write('host/src/main/index.test.ts', 'export {}\n')
  expect(repo.start().built).toBe(false)
  // A new source, and one taken away, are changes too; so is one that only changed its name.
  repo.write('host/src/shared/new.ts', 'export {}\n')
  expect(repo.start().built).toBe(true)
  renameSync(join(repo.root, 'host/src/shared/new.ts'), join(repo.root, 'host/src/shared/renamed.ts'))
  expect(repo.start().built).toBe(true)
  rmSync(join(repo.root, 'host/src/shared/renamed.ts'))
  expect(repo.start().built).toBe(true)
  expect(repo.start().built).toBe(false)
  // What the build wrote, gone: built again whatever the stamp says.
  rmSync(join(repo.host, 'out', 'preload', 'index.js'))
  expect(repo.start().built).toBe(true)
})

it("builds again when the SDK or a toolkit changes, or a toolkit's build is gone, and installs what a toolkit lacks", () => {
  const repo = fakeRepository()
  expect(repo.start()).toMatchObject({ status: 0, built: true, installed: false })
  for (const source of ['sdk/src/index.ts', 'sdk/package.json', 'toolkits/sample/main/index.ts', 'toolkits/sample/toolkit.json', 'toolkits/sample/build.mjs']) {
    repo.write(source, '// changed\n')
    expect([source, repo.start().built]).toEqual([source, true])
    expect([source, repo.start().built]).toEqual([source, false])
  }
  // What a build or an install wrote is no source, and neither is a test.
  for (const other of ['toolkits/sample/dist/other.js', 'toolkits/sample/node_modules/a/index.js', 'toolkits/sample/main.test.ts']) {
    repo.write(other, '// changed\n')
    expect([other, repo.start().built]).toEqual([other, false])
  }
  rmSync(join(repo.root, 'toolkits/sample/dist'), { recursive: true })
  expect(repo.start()).toMatchObject({ status: 0, built: true, installed: false })
  // A toolkit that came with a pull: its dependencies are not there yet.
  rmSync(join(repo.root, 'toolkits/sample/node_modules'), { recursive: true })
  expect(repo.start()).toMatchObject({ status: 0, installed: true })
})

it('keeps no stamp of a build that failed, nor one of sources saved while it ran', () => {
  const repo = fakeRepository()
  expect(repo.start().built).toBe(true)
  const stamp = readFileSync(join(repo.host, 'out', '.built'), 'utf8')
  repo.write('host/src/main/index.ts', 'export const a = 2\n')
  repo.write('bin/FAIL', '')
  const failed = repo.start()
  expect([failed.status, failed.built]).toEqual([1, true])
  expect(failed.stderr).toContain('building the app failed')
  expect(repo.started()).toHaveLength(1)
  expect(readFileSync(join(repo.host, 'out', '.built'), 'utf8')).toBe(stamp)
  rmSync(join(repo.root, 'bin/FAIL'))
  expect(repo.start().built).toBe(true)
  expect(repo.start().built).toBe(false)
  // A source saved during a build is not what was built: the stamp is of what the sources held when it began.
  repo.write('bin/EDIT', join(repo.root, 'host/src/main/index.ts'))
  repo.write('host/src/renderer/ui/Thing.tsx', 'export const b = 4\n')
  expect(repo.start().built).toBe(true)
  rmSync(join(repo.root, 'bin/EDIT'))
  expect(repo.start().built).toBe(true)
  expect(repo.start().built).toBe(false)
})

it('works through a link to it, from any folder', () => {
  const bin = temp('link')
  symlinkSync(script, join(bin, 'molda'))
  const linked = spawnSync('sh', [join(bin, 'molda'), '--print-command'], { encoding: 'utf8', cwd: bin, env: { PATH: process.env.PATH ?? '', HOME: bin } })
  expect(linked.stdout).toBe(run(['--print-command']).stdout)
})

it('writes nothing outside the repository', () => {
  // No desktop entry, no log: the only files it makes are the build's and its stamp.
  const text = readFileSync(script, 'utf8')
  expect(text).not.toMatch(/XDG_|\.local|applications|notify-send/)
})
