import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import type { ToolkitManifest } from '@molda/sdk'
import { chosenContainer, containerName, containerOf, handedProblem, imageVerdict, LOCK_LABEL, mountsFor, NO_RUNTIME_UNDER_TEST, platformOf, RUN_LABEL, runArgs, runtimeCommandOf, runtimeOf, runtimeWords, withoutRuntimeHint } from './container'

const amd = `sha256:${'a'.repeat(64)}`
const manifest = (container?: ToolkitManifest['container']): ToolkitManifest => ({
  id: 'kit', name: 'Kit', version: '1.0.0', sdk: '^1.2.0', description: 'A kit', items: [], dependsOn: [], views: [], panels: [],
  ...(container ? { container } : {})
})

test("containerOf answers the image by its platform's digest, with no network unless it says so", () => {
  const m = manifest({ image: 'ghcr.io/someone/kit-engine', digests: { 'linux/amd64': amd } })
  expect(containerOf(m, 'linux/amd64')).toEqual({ ref: `ghcr.io/someone/kit-engine@${amd}`, network: false })
  expect(containerOf(manifest({ ...m.container!, network: true, shm: '1g', megabytes: 1200 }), 'linux/amd64')).toEqual({ ref: `ghcr.io/someone/kit-engine@${amd}`, network: true, shm: '1g', megabytes: 1200 })
})

test('containerOf answers null for a platform with no digest, and for a manifest with no container', () => {
  expect(containerOf(manifest({ image: 'ghcr.io/someone/kit-engine', digests: { 'linux/amd64': amd } }), 'linux/arm64')).toBeNull()
  expect(containerOf(manifest(), 'linux/amd64')).toBeNull()
})

test("this computer's platform is a Linux of its processor, a Mac's too, and none for another processor", () => {
  expect(platformOf('x64')).toBe('linux/amd64')
  expect(platformOf('arm64')).toBe('linux/arm64')
  expect(platformOf('ia32')).toBeNull()
})

// What a run of the runtime is made of.

const REF = `ghcr.io/someone/kit-engine@${amd}`
const mounts = [{ path: '/opt/kit', mode: 'ro' as const }, { path: '/work/p/.molda/kit', mode: 'rw' as const }]
const spec = {
  name: 'molda-kit-0123abcd',
  runId: 'r1',
  user: { uid: 1000, gid: 1001 },
  offer: { ref: REF, network: false },
  mounts,
  env: { PYTHONPATH: '/opt/kit/engine/src', HOME: '/c/kit/_home' },
  workdir: '/opt/kit',
  command: ['/opt/venv/bin/python', '-m', 'engine', '--serve']
}

describe('runArgs', () => {
  test("a mount with a source of its own is mounted from it at its path, and the others at themselves", () => {
    const args = runArgs({ ...spec, mounts: [{ path: '/opt/kit', from: '/c/copy', mode: 'ro' }, ...mounts.slice(1)], runtime: { kind: 'docker', command: ['docker'], rootless: false } })
    expect(args.filter((_, i) => args[i - 1] === '-v')).toEqual(['/c/copy:/opt/kit:ro', '/work/p/.molda/kit:/work/p/.molda/kit:rw'])
  })

  test('the whole command line for Docker', () => {
    expect(runArgs({ ...spec, runtime: { kind: 'docker', command: ['docker'], rootless: false } })).toEqual([
      'docker', 'run', '--rm', '-i', '--init', '--pull', 'never', '--name', 'molda-kit-0123abcd', '--label', `${RUN_LABEL}=r1`,
      '--user', '1000:1001', '--network', 'none', '--security-opt', 'label=disable',
      '-v', '/opt/kit:/opt/kit:ro', '-v', '/work/p/.molda/kit:/work/p/.molda/kit:rw',
      '-e', 'HOME=/c/kit/_home', '-e', 'PYTHONPATH=/opt/kit/engine/src', '--workdir', '/opt/kit',
      REF, '/opt/venv/bin/python', '-m', 'engine', '--serve'
    ])
  })

  test('the whole command line for rootless Podman: keep-id in place of a user', () => {
    expect(runArgs({ ...spec, runtime: { kind: 'podman', command: ['podman'], rootless: true } })).toEqual([
      'podman', 'run', '--rm', '-i', '--init', '--pull', 'never', '--name', 'molda-kit-0123abcd', '--label', `${RUN_LABEL}=r1`,
      '--userns=keep-id', '--network', 'none', '--security-opt', 'label=disable',
      '-v', '/opt/kit:/opt/kit:ro', '-v', '/work/p/.molda/kit:/work/p/.molda/kit:rw',
      '-e', 'HOME=/c/kit/_home', '-e', 'PYTHONPATH=/opt/kit/engine/src', '--workdir', '/opt/kit',
      REF, '/opt/venv/bin/python', '-m', 'engine', '--serve'
    ])
  })

  test('rootful Podman takes the user as Docker does, and rootless Docker none: root in it is the person', () => {
    expect(runArgs({ ...spec, runtime: { kind: 'podman', command: ['podman'], rootless: false } })).toContain('1000:1001')
    const rootless = runArgs({ ...spec, runtime: { kind: 'docker', command: ['docker'], rootless: true } })
    expect(rootless).not.toContain('--user')
    expect(rootless).not.toContain('--userns=keep-id')
  })

  test('with the network the manifest asks for, no --network none; with shm, its size', () => {
    const args = runArgs({ ...spec, offer: { ref: REF, network: true, shm: '1g' }, runtime: { kind: 'docker', command: ['docker'], rootless: false } })
    expect(args).not.toContain('--network')
    expect(args.slice(args.indexOf('--shm-size'), args.indexOf('--shm-size') + 2)).toEqual(['--shm-size', '1g'])
  })

  test("a stand-in's command line comes first, whole", () => {
    expect(runArgs({ ...spec, runtime: { kind: 'docker', command: ['node', '/x/fake.mjs'], rootless: false } }).slice(0, 3)).toEqual(['node', '/x/fake.mjs', 'run'])
  })
})

describe('mountsFor', () => {
  const places = { toolkitDir: '/opt/kit', project: '/work/p', toolkitId: 'kit', cache: '/c/kit', previews: '/c/previews/.working', shelf: '/d/shelf' }

  test("the table of what an engine sees: the toolkit, the project, the toolkit's storage, its cache, the previews' working folder and the shelf", () => {
    expect(mountsFor(places)).toEqual([
      { path: '/opt/kit', mode: 'ro' },
      { path: '/work/p', mode: 'ro' },
      { path: '/work/p/.molda/kit', mode: 'rw' },
      { path: '/c/kit', mode: 'rw' },
      { path: '/c/previews/.working', mode: 'rw' },
      { path: '/d/shelf', mode: 'ro' }
    ])
  })

  test('with no project open, neither the project nor its storage; reads and writes after the rest', () => {
    expect(mountsFor({ ...places, project: null, shelf: null }, ['/r/scan.stl'], ['/w/out'])).toEqual([
      { path: '/opt/kit', mode: 'ro' },
      { path: '/c/kit', mode: 'rw' },
      { path: '/c/previews/.working', mode: 'rw' },
      { path: '/r/scan.stl', mode: 'ro' },
      { path: '/w/out', mode: 'rw' }
    ])
  })

  test("with the toolkit's folder read from a copy, only that mount has a source of its own; a read under it is covered, a write under it is the copy's", () => {
    const from = '/c/containers/kit/1.0.0-abc'
    const got = mountsFor({ ...places, toolkitFrom: from, project: null, shelf: null }, ['/opt/kit/data', '/r/a'], ['/opt/kit/scratch', '/w/out'])
    expect(got).toEqual([
      { path: '/opt/kit', from, mode: 'ro' },
      { path: '/c/kit', mode: 'rw' },
      { path: '/c/previews/.working', mode: 'rw' },
      { path: '/r/a', mode: 'ro' },
      { path: '/opt/kit/scratch', from: `${from}/scratch`, mode: 'rw' },
      { path: '/w/out', mode: 'rw' }
    ])
  })

  test("a folder that only starts with the toolkit's name is not under it", () => {
    const got = mountsFor({ ...places, toolkitFrom: '/c/copy', project: null, shelf: null }, ['/opt/kit-other'])
    expect(got.at(-1)).toEqual({ path: '/opt/kit-other', mode: 'ro' })
  })

  test('a path named twice the same way is mounted once', () => {
    expect(mountsFor({ ...places, project: null, shelf: null }, ['/opt/kit', '/r/a', '/r/a']).map((m) => m.path)).toEqual(['/opt/kit', '/c/kit', '/c/previews/.working', '/r/a'])
  })
})

describe('handedProblem: what reads and writes may name', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'molda handed-')))
  const home = join(root, 'home', 'person')
  mkdirSync(join(home, 'Downloads'), { recursive: true })
  writeFileSync(join(home, 'Downloads', 'scan.stl'), 'solid')
  symlinkSync('/etc', join(root, 'out'))
  writeFileSync(join(root, 'a:b'), '')
  // A link earlier in the path, to the home folder: the path's last name is no link.
  symlinkSync(home, join(root, 'tohome'))
  // A home that is reached by a link, as where /home is one: the home is named by its linked path.
  const linkedHome = join(root, 'linked-home')
  symlinkSync(home, linkedHome)
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('the home folder by its real path, where the home is named through a link, is refused', () => {
    expect(handedProblem([home], 'reads', linkedHome)).toMatch(/reads\[0\] is the home folder or holds it/)
    expect(handedProblem([join(home, 'Downloads')], 'reads', linkedHome)).toBeNull()
  })

  test('a file or a folder that is there, under the home folder too, passes', () => {
    expect(handedProblem([join(home, 'Downloads', 'scan.stl'), join(home, 'Downloads')], 'reads', home)).toBeNull()
    expect(handedProblem(undefined, 'writes', home)).toBeNull()
  })

  test.each([
    ['one that is not there', () => [join(root, 'gone')], /reads\[0\] is not there/],
    ['a link, which would lead elsewhere', () => [join(root, 'out')], /reads\[0\] is a link/],
    ['the home folder itself', () => [home], /reads\[0\] is the home folder or holds it/],
    ['what holds the home folder', () => [join(root, 'home')], /reads\[0\] is the home folder or holds it/],
    ['the root', () => ['/'], /reads\[0\] is the home folder or holds it/],
    ['a relative path', () => ['scan.stl'], /reads\[0\] is no whole path/],
    ['a path with a colon, which no mount can name', () => [join(root, 'a:b')], /reads\[0\] has a colon/],
    ['no list of strings', () => 'x' as unknown as string[], /reads must be a list of whole paths/],
    ['a path through a link to the home folder', () => [join(root, 'tohome', '.')], /reads\[0\] (is a link|leads through a link)/],
    ['a file through a link earlier in its path', () => [join(root, 'tohome', 'Downloads', 'scan.stl')], /reads\[0\] leads through a link/]
  ])('refuses %s, and names no path', (_what, paths, why) => {
    const said = handedProblem(paths(), 'reads', home)
    expect(said).toMatch(why)
    expect(said).not.toContain(root)
  })
})

test('a container is named molda-<id>-<8 hex>, and its run label and lock label are fixed', () => {
  expect(containerName('kit')).toMatch(/^molda-kit-[0-9a-f]{8}$/)
  expect(containerName('kit')).not.toBe(containerName('kit'))
  expect(RUN_LABEL).toBe('me.luisg.molda.run')
  expect(LOCK_LABEL).toBe('me.luisg.molda.lock')
})

test('runtimeOf tells Docker and Podman by what --version says, and nothing else', () => {
  expect(runtimeOf('Docker version 27.3.1, build ce12230')).toEqual({ kind: 'docker', version: '27.3.1' })
  expect(runtimeOf('podman version 5.2.0')).toEqual({ kind: 'podman', version: '5.2.0' })
  expect(runtimeOf('nerdctl version 1')).toBeNull()
})

const DAEMON = "docker: Error response from daemon: error while creating mount source path '/a': mkdir /a: file exists"

describe("what a runtime says around its error", () => {
  test.each([
    ['Docker 29', `${DAEMON}\n\nRun 'docker run --help' for more information`],
    ['an older Docker', `${DAEMON}\nSee 'docker run --help'.`],
    ['a Docker that waited for the container', `${DAEMON}.\nERRO[0000] error waiting for container: context canceled`],
    ['Podman', `${DAEMON}\nSee 'podman run --help'`],
    ['a flag it does not know', `${DAEMON}\n\nUsage:  docker run [OPTIONS] IMAGE [COMMAND] [ARG...]\n\nRun 'docker run --help' for more information`]
  ])("is left out of an engine's last lines: %s", (_what, said) => {
    expect(withoutRuntimeHint(said).replace(/\.$/, '')).toBe(DAEMON)
  })

  test('an old Docker waiting for the container is left out only where it says it was cancelled', () => {
    expect(withoutRuntimeHint(`${DAEMON}\ntime="2026-01-02T03:04:05Z" level=error msg="error waiting for container: context canceled"`)).toBe(DAEMON)
    for (const reason of ['ERRO[0000] error waiting for container: unexpected EOF', 'ERRO[0000] error waiting for container: context canceled while the disk was full', 'time="2026-01-02T03:04:05Z" level=error msg="error waiting for container: invalid character"']) {
      expect(withoutRuntimeHint(`starting\n${reason}`)).toBe(`starting\n${reason}`)
      expect(runtimeWords(reason)).toBe(reason)
    }
  })

  test('lines that were all noise are answered with the words for no reason, and none with none', () => {
    expect(withoutRuntimeHint("\nRun 'docker run --help' for more information")).toBe('it gave no reason')
    expect(withoutRuntimeHint('')).toBe('')
    expect(withoutRuntimeHint('\n\n')).toBe('')
  })

  test("an engine's own lines are left as they are, but for empty ones at the end", () => {
    const own = "starting\n\nUsage: kit [--help]\nRun 'kit --help' for more information"
    expect(withoutRuntimeHint(`${own}\n\n`)).toBe(own)
    expect(withoutRuntimeHint('')).toBe('')
  })

  test('is quoted in one line, by the last few lines that say something', () => {
    expect(runtimeWords(`Error: one\n\ntwo\nError: three\nfour\nerrors pretty printing info\n`)).toBe('two three four')
    expect(runtimeWords(`${DAEMON}\n\nRun 'docker run --help' for more information\n`)).toBe(DAEMON)
    expect(runtimeWords('\n  \n')).toBe('')
  })
})

describe('imageVerdict', () => {
  const inspect = (labels: Record<string, string> | null, arch = 'amd64', size = 1_234_000_000) =>
    JSON.stringify([{ Os: 'linux', Architecture: arch, Size: size, Config: { Labels: labels } }])
  const lock = 'f'.repeat(64)

  test('present, of this platform and made from the lock: made and current, with its size', () => {
    expect(imageVerdict(inspect({ [LOCK_LABEL]: lock }), 'linux/amd64', [lock])).toEqual({ made: true, current: true, size: 1_234_000_000 })
  })

  test('absent: neither, and it says to get it', () => {
    expect(imageVerdict(null, 'linux/amd64', [lock])).toMatchObject({ made: false, current: false, problem: expect.stringMatching(/not here yet.*Get the image/) })
  })

  test('made from another lock, or with no label: made, not current, in words', () => {
    expect(imageVerdict(inspect({ [LOCK_LABEL]: 'e'.repeat(64) }), 'linux/amd64', [lock])).toMatchObject({ made: true, current: false, problem: expect.stringMatching(/another uv\.lock/) })
    expect(imageVerdict(inspect(null), 'linux/amd64', [lock])).toMatchObject({ made: true, current: false, problem: expect.stringMatching(/another uv\.lock/) })
  })

  test("of another platform: not made, in its own words", () => {
    expect(imageVerdict(inspect({ [LOCK_LABEL]: lock }, 'arm64'), 'linux/amd64', [lock])).toMatchObject({ made: false, current: false, problem: expect.stringMatching(/linux\/arm64.*linux\/amd64/) })
  })

  // An answer that cannot be read is no answer: nothing is known of the image.
  test('an answer that cannot be read: not asked, in words', () => {
    for (const said of ['no JSON', '[]']) {
      expect(imageVerdict(said, 'linux/amd64', [lock])).toEqual({ made: false, current: false, asked: false, problem: 'The runtime said something of the image that MOLDA cannot read.' })
    }
  })

  test('made from one of several locks: current', () => {
    expect(imageVerdict(inspect({ [LOCK_LABEL]: lock }), 'linux/amd64', ['e'.repeat(64), lock])).toMatchObject({ made: true, current: true })
  })

  test('with no lock to compare: made, not current', () => {
    expect(imageVerdict(inspect({ [LOCK_LABEL]: lock }), 'linux/amd64', [])).toMatchObject({ made: true, current: false })
  })
})

test("chosenContainer: the manifest's image only where the person chose a container for that toolkit on this computer", () => {
  const m = manifest({ image: 'ghcr.io/someone/kit-engine', digests: { 'linux/amd64': amd } })
  expect(chosenContainer({ kit: 'container' }, m, 'linux/amd64')).toEqual({ ref: `ghcr.io/someone/kit-engine@${amd}`, network: false })
  expect(chosenContainer(undefined, m, 'linux/amd64')).toBeNull()
  expect(chosenContainer({ other: 'container' }, m, 'linux/amd64')).toBeNull()
  expect(chosenContainer({ kit: 'container' }, m, 'linux/arm64')).toBeNull()
  expect(chosenContainer({ kit: 'container' }, manifest(), 'linux/amd64')).toBeNull()
})

describe('the runtime a run asks', () => {
  test('outside a test, the one on PATH: none is named, and the variable is not heard', () => {
    expect(runtimeCommandOf({ MOLDA_CONTAINER_CMD: 'node fake.mjs' }, false)).toBeUndefined()
  })

  test('under test, the stand-in it names, as a JSON list or as words', () => {
    expect(runtimeCommandOf({ MOLDA_CONTAINER_CMD: '["/usr/bin/node", "/a b/fake.mjs"]' }, true)).toEqual(['/usr/bin/node', '/a b/fake.mjs'])
    expect(runtimeCommandOf({ MOLDA_CONTAINER_CMD: ' node  fake.mjs ' }, true)).toEqual(['node', 'fake.mjs'])
  })

  test('under test with none named, a command that is not there: a real Docker or Podman is never asked', () => {
    expect(runtimeCommandOf({}, true)).toEqual([NO_RUNTIME_UNDER_TEST])
    expect(runtimeCommandOf({ MOLDA_CONTAINER_CMD: '  ' }, true)).toEqual([NO_RUNTIME_UNDER_TEST])
    expect(NO_RUNTIME_UNDER_TEST).toMatch(/^\/nonexistent\//)
  })
})
