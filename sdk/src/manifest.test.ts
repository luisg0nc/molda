import { describe, expect, test } from 'vitest'
import packageJson from '../package.json'
import { parseManifest, SDK_VERSION, THREE_VERSION } from './index'
import { KIT_CLASSES, THEME_TOKENS } from './ui'

const good = { id: 'example', name: 'Example', version: '0.1.0', sdk: '^0.4.0', description: 'Shows the contract', items: [], dependsOn: [] }
const full = { ...good, items: [{ kind: 'note', name: 'Note' }], dependsOn: ['other'], main: 'dist/main.js', skill: 'skill', agents: 'agents', ui: 'dist/ui.js', views: [{ id: 'text', kind: 'note', name: 'Text' }], panels: [{ id: 'count', kind: 'note', name: 'Count' }] }

/** The problems of a value that must be refused. */
function problemsOf(value: unknown): string[] {
  const r = parseManifest(value)
  if (r.ok) throw new Error(`taken: ${JSON.stringify(value)}`)
  return r.problems
}

test('the classes of the kit that 1.0 promises', () => {
  expect(KIT_CLASSES).toEqual(['molda-button', 'molda-button-ink', 'molda-button-line', 'molda-button-quiet', 'molda-field', 'molda-field-label'])
})

test('the tokens of the look that are promised', () => {
  expect(THEME_TOKENS).toEqual([
    '--surface', '--raised', '--sunk', '--ink', '--ink-2', '--muted', '--line', '--line-2', '--accent', '--accent-soft',
    // `--font-name` since 1.4.
    '--on-accent', '--ok', '--warn', '--fail', '--font-name', '--font-ui', '--font-mono', '--radius', '--radius-control'
  ])
})

test('SDK_VERSION is the version of the package', () => expect(SDK_VERSION).toBe(packageJson.version))

test('the versions of the contract and of its three.js', () => {
  expect(SDK_VERSION).toBe('1.5.0')
  expect(THREE_VERSION).toBe('0.186.1')
})

test('THREE_VERSION is the three.js the package asks for', () => expect(packageJson.peerDependencies.three).toBe(THREE_VERSION))

test('zod is the user\'s own, 4.1.13 or later: its shapes are read by the host with another copy', () => {
  expect(packageJson.peerDependencies.zod).toBe('^4.1.13')
  expect(packageJson.dependencies).not.toHaveProperty('zod')
})

test("Node's types, which type an engine's pipes, are the user's own to bring, 22 or later", () => {
  expect(packageJson.peerDependencies['@types/node']).toBe('>=22')
  expect(packageJson.peerDependenciesMeta['@types/node']).toEqual({ optional: true })
  expect(packageJson.dependencies).not.toHaveProperty('@types/node')
})

test('a whole manifest parses, and with no views or panels it has none', () => expect(parseManifest(good)).toStrictEqual({ ok: true, manifest: { ...good, views: [], panels: [] } }))

test('a manifest with every field parses', () => expect(parseManifest(full)).toEqual({ ok: true, manifest: full }))

test.each([
  [{ ...good, id: 'Example' }, /id/], [{ ...good, id: 'molda' }, /id/], [{ ...good, id: 'chat' }, /id/], [{ ...good, id: 'history' }, /id/], [{ ...good, id: 'builds' }, /id/], [{ ...good, dependsOn: ['chat'] }, /dependsOn/], [{ ...good, version: '1' }, /version/],
  [{ ...good, sdk: 'latest' }, /sdk/], [{ ...good, main: '../x.js' }, /main/], [{ ...good, ui: '../x.js' }, /ui/], [{ ...good, main: '/abs.js' }, /main/],
  [{ ...good, description: 'a\nb' }, /description/], [{ ...good, items: [{ kind: 'Note', name: 'Note' }] }, /kind/],
  [{ ...good, dependsOn: ['example'] }, /itself/], [null, /object/]
])('refuses %j', (value, why) => {
  expect(problemsOf(value).join(' ')).toMatch(why)
})

test.each([true, false])('a manifest may say startsOff %s, which is kept and warned of by nothing (1.4)', (startsOff) => {
  expect(parseManifest({ ...good, startsOff })).toStrictEqual({ ok: true, manifest: { ...good, views: [], panels: [], startsOff } })
})

test.each(['yes', 'true', 1, null, {}])('refuses a startsOff of %j', (startsOff) => {
  expect(problemsOf({ ...good, startsOff })).toEqual(['startsOff must be true or false'])
})

describe('the edges of each field', () => {
  test.each([
    { id: 'ab' }, { id: `a${'b'.repeat(30)}` }, { id: 'a-1' },
    { name: 'x' }, { name: 'x'.repeat(40) },
    { version: '1.2.3-rc.1' }, { version: '1.2.3+build.5' },
    { sdk: '0.1.0' }, { sdk: '>=0.1.0 <0.3.0' }, { sdk: '^9.0.0' },
    { description: 'x'.repeat(140) },
    { items: [{ kind: 'n', name: 'N' }, { kind: 'long-note-2', name: 'Long note' }] },
    { main: './dist/main.js' }, { main: 'main..js' }, { skill: 'skill/' }, { agents: 'more/agents' },
    { ui: './dist/ui.js' }, { views: [] }
  ])('takes %j', (change) => {
    expect(parseManifest({ ...good, ...change })).toMatchObject({ ok: true })
  })

  test.each([
    ['id', 'a'], ['id', `a${'b'.repeat(31)}`], ['id', '1ab'], ['id', 'a_b'], ['id', 'example\n'], ['id', 7],
    ['name', ''], ['name', '   '], ['name', 'x'.repeat(41)], ['name', 'a\nb'],
    ['version', 'v1.2.3'], ['version', ' 1.2.3'], ['version', '1.2.3 '], ['version', '1.2'],
    // semver reads an empty range as "any version"; a toolkit has to say which it was written against.
    ['sdk', ''], ['sdk', '  '], ['sdk', 1],
    ['description', ''], ['description', '  '], ['description', 'x'.repeat(141)], ['description', 'a\rb'], ['description', 'a\u2028b'],
    ['items', 'note'], ['dependsOn', 'other'],
    ['main', ''], ['main', 'dist/../../x.js'], ['main', 'dist\\main.js'], ['main', 'C:/main.js'], ['main', 'dist/'],
    ['main', '.'], ['main', 'a\0b'], ['main', 3],
    ['skill', '..'], ['skill', '/skill'], ['skill', './'],
    ['agents', 'a/../..'], ['agents', '/agents'], ['agents', '.'],
    ['ui', '../x.js'], ['ui', '/abs.js'], ['ui', ''], ['ui', 'dist/'], ['ui', 3],
    ['views', 'text']
  ])('refuses %s %j, naming the field', (field, value) => {
    const problems = problemsOf({ ...good, [field]: value })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(new RegExp(`^${field} `))
  })

  test.each(['id', 'name', 'version', 'sdk', 'description', 'items', 'dependsOn'])('refuses a manifest with no %s', (field) => {
    const problems = problemsOf(Object.fromEntries(Object.entries(good).filter(([key]) => key !== field)))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(new RegExp(`^${field} `))
  })

  test.each([
    [[{ kind: 'note', name: '' }], /^items\[0\]\.name /],
    [[{ kind: 'note', name: 'Note' }, { name: 'Other' }], /^items\[1\]\.kind /],
    [['note'], /^items\[0\] .*object/],
    [[{ kind: 'note', name: 'Note' }, { kind: 'note', name: 'Again' }], /^items .*"note" twice/]
  ])('refuses the items %j', (items, why) => {
    const problems = problemsOf({ ...good, items })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(why)
  })

  const noted = { ...good, items: [{ kind: 'note', name: 'Note' }, { kind: 'list', name: 'List' }] }
  const text = { id: 'text', kind: 'note', name: 'Text' }

  test.each([
    [[text]],
    [[{ ...text, id: 't', name: 'x'.repeat(40) }, { ...text, id: 'side-2' }]],
    // One id for two kinds is two views.
    [[text, { ...text, kind: 'list' }]]
  ])('takes the views %j', (views) => {
    expect(parseManifest({ ...noted, ui: 'dist/ui.js', views })).toMatchObject({ ok: true, manifest: { views } })
  })

  test.each([
    [[{ ...text, kind: 'drawing' }], 'views[0].kind must be a kind this toolkit lists'],
    [[text, { ...text, id: 'other', kind: 7 }], 'views[1].kind must be a kind this toolkit lists'],
    [[{ ...text, id: 'scene' }], 'views[0].id must not be "scene", which is the host\'s'],
    [[{ ...text, id: 'Text' }], 'views[0].id must be small letters, digits or hyphens, a letter first'],
    [[{ ...text, name: '' }], 'views[0].name must be 1 to 40 characters on one line'],
    [[{ ...text, name: 'x'.repeat(41) }], 'views[0].name must be 1 to 40 characters on one line'],
    [[{ ...text, name: 'a\nb' }], 'views[0].name must be 1 to 40 characters on one line'],
    [['text'], 'views[0] must be an object with an id, a kind and a name'],
    [[text, { ...text, name: 'Again' }], 'views has "note/text" twice']
  ])('refuses the views %j', (views, why) => {
    expect(problemsOf({ ...noted, views })).toEqual([why])
  })

  test.each([[[text]], [[{ ...text, id: 't', name: 'x'.repeat(40) }, { ...text, id: 'side-2' }]], [[text, { ...text, kind: 'list' }]]])(
    'takes the panels %j',
    (panels) => {
      expect(parseManifest({ ...noted, ui: 'dist/ui.js', panels })).toMatchObject({ ok: true, manifest: { panels } })
    }
  )

  test('a panel may have the id of a view', () => {
    expect(parseManifest({ ...noted, views: [text], panels: [text] })).toMatchObject({ ok: true })
  })

  test.each([
    [[{ ...text, kind: 'drawing' }], 'panels[0].kind must be a kind this toolkit lists'],
    [[text, { ...text, id: 'other', kind: 7 }], 'panels[1].kind must be a kind this toolkit lists'],
    [[{ ...text, id: 'scene' }], 'panels[0].id must not be "scene", which is the host\'s'],
    [[{ ...text, id: 'Text' }], 'panels[0].id must be small letters, digits or hyphens, a letter first'],
    [[{ ...text, name: '' }], 'panels[0].name must be 1 to 40 characters on one line'],
    [[{ ...text, name: 'x'.repeat(41) }], 'panels[0].name must be 1 to 40 characters on one line'],
    [[{ ...text, name: 'a\nb' }], 'panels[0].name must be 1 to 40 characters on one line'],
    [['text'], 'panels[0] must be an object with an id, a kind and a name'],
    [[text, { ...text, name: 'Again' }], 'panels has "note/text" twice'],
    ['text', 'panels must be a list, which may be empty']
  ])('refuses the panels %j', (panels, why) => {
    expect(problemsOf({ ...noted, panels })).toEqual([why])
  })

  test('a view of a kind not listed is reported beside the other problems', () => {
    expect(problemsOf({ ...noted, version: '1', views: [{ ...text, kind: 'drawing' }] })).toHaveLength(2)
  })

  test('with items that are no list, no view is said to be of an unlisted kind', () => {
    expect(problemsOf({ ...good, items: 'note', views: [text] })).toEqual(['items must be a list, which may be empty'])
  })

  test.each([
    [['Other'], /^dependsOn\[0\] /],
    [['other', 'molda'], /^dependsOn\[1\] /],
    [['other', 'other'], /^dependsOn .*"other" twice/]
  ])('refuses dependsOn %j', (dependsOn, why) => {
    const problems = problemsOf({ ...good, dependsOn })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(why)
  })

  test.each([undefined, 'toolkit', 4, [good]])('refuses %j, which is no object', (value) => {
    expect(problemsOf(value)).toEqual(['the manifest must be an object'])
  })
})

describe("no toolkit's id is a name the host has under .molda/, where a toolkit's folder is named by its id", () => {
  // Every folder and file the host keeps in `<project>/.molda/`. `.gitignore` and the files moved aside or being made
  // there have a dot in their names, which no id has.
  const HOST_KEEPS = [
    'builds/', 'history/', 'brief/', 'brief.json', 'brief-state.json', 'chat/', 'exports.json', 'marks.json', 'pictures/', 'session.json'
  ]
  /** A folder's name, or a file's without its ending: what a person or a later host could take an id for. */
  const stem = (name: string): string => name.replace(/\/$|\.json$/, '')

  test.each([...new Set(['molda', ...HOST_KEEPS.map(stem)])])('%s', (id) => {
    expect(problemsOf({ ...good, id })).toEqual([expect.stringMatching(/^id must be /)])
    expect(problemsOf({ ...good, dependsOn: [id] })).toEqual([expect.stringMatching(/^dependsOn\[0\] must be /)])
  })

  // What the host adds there in a 1.y begins with an underscore, so that no new id has to be kept from toolkits.
  test.each(['_', '_new', '_new-folder'])('and none begins with an underscore, as %s does', (id) => {
    expect(problemsOf({ ...good, id })).toHaveLength(1)
  })
})

test('every problem is reported, not the first alone', () => {
  expect(problemsOf({ ...good, id: 'X', version: '1' })).toHaveLength(2)
})

test('a toolkit that depends on itself is reported beside the other problems', () => {
  const problems = problemsOf({ ...good, version: '1', dependsOn: ['example'] })
  expect(problems).toHaveLength(2)
  expect(problems.join(' ')).toMatch(/itself/)
})

describe('the icon', () => {
  /** What a manifest with this `icon` is read as, which is never a refusal. */
  const read = (icon: unknown) => {
    const r = parseManifest({ ...good, icon })
    if (!r.ok) throw new Error(`refused: ${r.problems.join('; ')}`)
    return r
  }

  test.each([
    [{ light: 'icons/mark.svg' }],
    [{ light: 'mark.SVG', small: { light: 'small.svg' } }],
    [{ light: './mark.svg', small: { light: 'small.svg' } }]
  ])('takes %j with no warning', (icon) => {
    expect(read(icon)).toStrictEqual({ ok: true, manifest: { ...good, views: [], panels: [], icon } })
  })

  const PATH = 'must be the relative path of a .svg file inside the toolkit, with / and no ".."'
  const SET = 'must be an object with a light file'
  const unknown = (path: string): string => `${path} is not known to this MOLDA and is left out`

  test('an icon with dark answers a warning and loads', () => {
    const r = read({ light: 'mark.svg', dark: 'mark-dark.svg' })
    expect(r.manifest.icon).toStrictEqual({ light: 'mark.svg' })
    expect(r.warnings).toEqual([unknown('icon.dark')])
  })

  test.each<[string, unknown, unknown, string[]]>([
    ['a string', 'mark.svg', undefined, [`icon ${SET}`]],
    ['null', null, undefined, [`icon ${SET}`]],
    ['a list', ['mark.svg'], undefined, [`icon ${SET}`]],
    ['no light file', {}, undefined, [`icon.light ${PATH}`]],
    ['a light file that leads out', { light: '../mark.svg' }, undefined, [`icon.light ${PATH}`]],
    ['a light file from the root', { light: '/mark.svg' }, undefined, [`icon.light ${PATH}`]],
    ['a light file that is no .svg', { light: 'dist/main.js' }, undefined, [`icon.light ${PATH}`]],
    ['a folder for a light file', { light: 'mark.svg/' }, undefined, [`icon.light ${PATH}`]],
    ['a small set that is a string', { light: 'mark.svg', small: 'small.svg' }, { light: 'mark.svg' }, [`icon.small ${SET}`]],
    ['a small set with no light file', { light: 'mark.svg', small: {} }, { light: 'mark.svg' }, [`icon.small.light ${PATH}`]],
    ['a dark file in the small set, which is not looked at', { light: 'mark.svg', small: { light: 's.svg', dark: 7 } }, { light: 'mark.svg', small: { light: 's.svg' } }, [unknown('icon.small.dark')]],
    ['an unknown key beside a bad light file', { light: 7, dark: 'd.svg' }, undefined, [unknown('icon.dark'), `icon.light ${PATH}`]]
  ])('%s is warned about and left out, and never refuses the manifest', (_what, icon, kept, warnings) => {
    const r = read(icon)
    expect(r.manifest.icon).toStrictEqual(kept)
    expect(r.warnings).toEqual(warnings)
  })

  test('a manifest that is refused for another field says nothing of its icon among the problems', () => {
    expect(problemsOf({ ...good, version: '1', icon: 7 })).toHaveLength(1)
  })
})

describe('an unknown key answers a warning and loads', () => {
  const note = { kind: 'note', name: 'Note' }
  const drawn = { id: 'text', kind: 'note', name: 'Text' }
  const known = { ...good, items: [note], views: [drawn], panels: [drawn] }
  const small = { light: 'small.svg' }

  test.each<[string, object, object, string]>([
    ['at the top', { ...known, author: 'someone' }, known, 'author'],
    ['in icon', { ...known, icon: { light: 'mark.svg', tint: true } }, { ...known, icon: { light: 'mark.svg' } }, 'icon.tint'],
    ['in icon.small', { ...known, icon: { light: 'mark.svg', small: { ...small, size: 16 } } }, { ...known, icon: { light: 'mark.svg', small } }, 'icon.small.size'],
    ['in an items entry', { ...known, items: [{ ...note, icon: 'x' }] }, known, 'items[0].icon'],
    ['in a views entry', { ...known, views: [{ ...drawn, wide: true }] }, known, 'views[0].wide'],
    ['in a panels entry', { ...known, panels: [{ ...drawn, side: 'left' }] }, known, 'panels[0].side']
  ])('%s', (_where, value, manifest, path) => {
    expect(parseManifest(value)).toStrictEqual({ ok: true, manifest, warnings: [`${path} is not known to this MOLDA and is left out`] })
  })

  test('one warning for each, the same key in two entries too, and each on one line', () => {
    const r = parseManifest({ ...known, 'a\nb': 1, items: [{ ...note, x: 1 }, { kind: 'list', name: 'List', x: 2 }] })
    expect(r).toMatchObject({
      ok: true,
      warnings: ['a b', 'items[0].x', 'items[1].x'].map((path) => `${path} is not known to this MOLDA and is left out`)
    })
  })

  test('a manifest that is refused says nothing of its unknown keys among the problems', () => {
    expect(problemsOf({ ...known, version: '1', author: 'someone' })).toHaveLength(1)
  })
})

describe('the container an engine may run in (1.2)', () => {
  const amd = `sha256:${'a'.repeat(64)}`
  const arm = `sha256:${'b'.repeat(64)}`
  const container = { image: 'ghcr.io/someone/example-engine', digests: { 'linux/amd64': amd, 'linux/arm64': arm } }

  test('a whole one parses, network and shm with it', () => {
    const whole = { ...container, network: true, shm: '1g', megabytes: 1200 }
    expect(parseManifest({ ...good, container: whole })).toStrictEqual({ ok: true, manifest: { ...good, views: [], panels: [], container: whole } })
  })

  test('one platform is enough, and a registry with a port and a deep path is an address', () => {
    for (const image of ['ghcr.io/someone/example-engine', 'registry.example.org:5000/a/b/c', 'localhost:5000/engine', 'ghcr.io/some_one/a.b-c'])
      expect(parseManifest({ ...good, container: { image, digests: { 'linux/arm64': arm } } }).ok).toBe(true)
  })

  test.each([
    ['a tag', { ...container, image: 'ghcr.io/someone/example-engine:latest' }, /container\.image/],
    ['a digest in the address', { ...container, image: `ghcr.io/someone/example-engine@${amd}` }, /container\.image/],
    ['no registry', { ...container, image: 'someone/example-engine' }, /container\.image/],
    ['capitals', { ...container, image: 'ghcr.io/Someone/engine' }, /container\.image/],
    ['a digest that is no sha256', { ...container, digests: { 'linux/amd64': `sha512:${'a'.repeat(64)}` } }, /container\.digests/],
    ['a digest of the wrong length', { ...container, digests: { 'linux/amd64': `sha256:${'a'.repeat(63)}` } }, /container\.digests/],
    ['a digest in capitals', { ...container, digests: { 'linux/amd64': `sha256:${'A'.repeat(64)}` } }, /container\.digests/],
    ['an unknown platform', { ...container, digests: { 'windows/amd64': amd } }, /container\.digests/],
    ['no digest', { ...container, digests: {} }, /container\.digests/],
    ['a network that is no boolean', { ...container, network: 'yes' }, /container\.network/],
    ['shm over 4g', { ...container, shm: '5g' }, /container\.shm/],
    ['shm over 4g in megabytes', { ...container, shm: '4097m' }, /container\.shm/],
    ['shm that is no size', { ...container, shm: 'lots' }, /container\.shm/],
    ['shm of nothing', { ...container, shm: '0m' }, /container\.shm/],
    ['no image', { digests: container.digests }, /container\.image/],
    ['megabytes of nothing', { ...container, megabytes: 0 }, /container\.megabytes/],
    ['megabytes past 20000', { ...container, megabytes: 20001 }, /container\.megabytes/],
    ['megabytes that are no whole number', { ...container, megabytes: 1.5 }, /container\.megabytes/],
    ['no object', 'ghcr.io/someone/example-engine', /container/]
  ])('refuses %s', (_what, value, why) => {
    expect(problemsOf({ ...good, container: value }).join(' ')).toMatch(why)
  })

  test('4g is the most shm, and k and m are sizes', () => {
    for (const shm of ['4g', '4096m', '64m', '512k']) expect(parseManifest({ ...good, container: { ...container, shm } }).ok).toBe(true)
  })

  test('an unknown key in it answers a warning and loads', () => {
    expect(parseManifest({ ...good, container: { ...container, gpu: true } })).toStrictEqual({
      ok: true,
      manifest: { ...good, views: [], panels: [], container },
      warnings: ['container.gpu is not known to this MOLDA and is left out']
    })
  })
})
