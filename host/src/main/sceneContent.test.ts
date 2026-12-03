import { mkdir, mkdtemp, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Alternate, ItemInfo,KindDef, ProjectRef, SceneContent } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_SERVED_BYTES, serve } from './protocols'
import { resolveContent, SCENE_TIMEOUT_MS, SceneDesk, sceneProblem } from './sceneContent'

/** A binary glTF whose JSON chunk is `json` as it stands, with no binary chunk. */
function glbOf(json: string): Buffer {
  const chunk = Buffer.from(json.padEnd(Math.ceil(Buffer.byteLength(json) / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.write('glTF', 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + chunk.length, 8)
  head.writeUInt32LE(chunk.length, 12)
  head.write('JSON', 16)
  return Buffer.concat([head, chunk])
}
const GLB = glbOf(JSON.stringify({ asset: { version: '2.0' }, nodes: [{ name: 'body' }, { name: 'title' }, {}] }))
const MAP = { format: 1, nodes: { body: 'body' }, ranges: [{ node: 'title', from: 0, to: 2, ref: 'title/front' }] }

let temp: string
let project: ProjectRef
let item: ItemInfo
let storage: string
let glb: string
let refs: string

const put = async (file: string, data: string | Uint8Array): Promise<void> => {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data)
}

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'molda-scene-')))
  project = { id: 'p000000000000', dir: join(temp, 'lamp'), name: 'lamp' }
  item = { id: 'todo', toolkit: 'example', kind: 'note', dir: join(project.dir, 'todo') }
  storage = join(project.dir, '.molda', 'example')
  glb = join(storage, 'todo', 'note.glb')
  refs = join(storage, 'todo', 'note.refs.json')
  await put(glb, GLB)
  await put(refs, JSON.stringify(MAP))
})

afterEach(async () => {
  vi.useRealTimers()
  await rm(temp, { recursive: true, force: true })
})

const kindOf = (scene?: KindDef['scene']): KindDef => ({ kind: 'note', name: 'Note', ...(scene ? { scene } : {}) })
const resolved = (content: Partial<SceneContent> = {}) => resolveContent(project, item, kindOf(() => ({ glb, refs, version: 'v1', ...content })))
const problem = async (content?: Partial<SceneContent>): Promise<string | null> => {
  const answer = await resolved(content)
  return answer.ok ? null : answer.problem
}

describe('resolveContent', () => {
  test('asks the kind of the item, and answers the glb on molda-project with the ref map and the version', async () => {
    let asked: unknown
    const answer = await resolveContent(project, item, kindOf((...args) => ((asked = args), { glb, refs, version: 'v1' })))
    expect(asked).toEqual([item, { project }])
    expect(answer).toEqual({ ok: true, glb: 'molda-project://p000000000000/example/todo/note.glb?v=v1', refs: MAP, version: 'v1' })
  })

  test('passes on that a content covers, when it says so with true and nothing else', async () => {
    expect(await resolved({ covers: true })).toMatchObject({ ok: true, covers: true })
    expect(await resolved({ covers: 'yes' as never })).not.toHaveProperty('covers')
    expect(await resolved()).not.toHaveProperty('covers')
  })

  test('the URL it answers is served, whatever the names and the version hold', async () => {
    const odd = join(storage, 'a b', '100% #1?.glb')
    await put(odd, GLB)
    const answer = await resolved({ glb: odd, version: 'a&b #2' })
    expect(answer).toMatchObject({ ok: true, version: 'a&b #2' })
    const url = (answer as { glb: string }).glb
    expect(new URL(url).searchParams.get('v')).toBe('a&b #2')
    const served = await serve(url, { toolkit: () => undefined, icons: () => undefined, project: () => project.dir })
    expect(Buffer.from(await served.arrayBuffer())).toEqual(GLB)
  })

  test('a kind with no scene draws nothing, and so does an item that has none yet', async () => {
    expect(await resolveContent(project, item, kindOf())).toEqual({ ok: false, problem: 'its kind draws nothing' })
    expect(await resolveContent(project, item, kindOf(() => null))).toEqual({ ok: false, problem: 'there is nothing to draw yet', empty: true })
  })

  test('a scene that throws is refused with its message', async () => {
    for (const scene of [() => { throw new Error('no engine') }, async () => Promise.reject(new Error('no engine'))]) {
      expect(await resolveContent(project, item, kindOf(scene))).toEqual({ ok: false, problem: 'the toolkit could not say what to draw: no engine' })
    }
  })

  test('a scene that does not answer is refused after 30 s', async () => {
    vi.useFakeTimers()
    const answer = resolveContent(project, item, kindOf(() => new Promise<never>(() => {})))
    await vi.advanceTimersByTimeAsync(SCENE_TIMEOUT_MS)
    expect(SCENE_TIMEOUT_MS).toBe(30_000)
    expect(await answer).toEqual({ ok: false, problem: 'the toolkit did not say what to draw in 30 s' })
  })

  test.each([
    ['nothing', undefined], ['a string', 'note.glb'], ['no glb', { refs: 'a', version: '1' }], ['no ref map', { glb: 'a', version: '1' }],
    ['no version', { glb: 'a', refs: 'b' }], ['an empty version', { glb: 'a', refs: 'b', version: '' }], ['a version that is no string', { glb: 'a', refs: 'b', version: 3 }]
  ])('an answer of %s is refused', async (_what, answer) => {
    expect(await resolveContent(project, item, kindOf(() => answer as never))).toEqual({
      ok: false, problem: 'the toolkit did not answer a glb, a ref map and a version'
    })
  })

  describe.each([
    ['glb', 'the .glb'],
    ['refs', 'the ref map']
  ] as const)('the path of the %s', (key, name) => {
    const file = (): string => (key === 'glb' ? glb : refs)
    const under = 'is not under .molda/example/'

    test('must be under the storage of the item’s toolkit', async () => {
      const elsewhere = [
        join(temp, 'x'), join(project.dir, 'todo', 'x'), join(project.dir, '.molda', 'x'), join(project.dir, '.molda', 'other', 'x'),
        join(project.dir, '.molda', 'example-two', 'x'), storage, `${storage}/../other/x`
      ]
      for (const path of elsewhere) {
        await put(join(project.dir, '.molda', 'other', 'x'), GLB)
        expect([path, await problem({ [key]: path })]).toEqual([path, `${name} ${under}`])
      }
    })

    test('must be a whole path', async () => {
      expect(await problem({ [key]: 'todo/note.glb' })).toBe(`${name} ${under}`)
    })

    test('must be there', async () => {
      await rm(file())
      expect(await problem()).toBe(`${name} is not there`)
    })

    test('must not be a link that leads out', async () => {
      await rm(file())
      await put(join(project.dir, '.molda', 'other', 'x'), key === 'glb' ? GLB : JSON.stringify(MAP))
      await symlink(join(project.dir, '.molda', 'other', 'x'), file())
      expect(await problem()).toBe(`${name} is behind a link that leads out of .molda/example/`)
    })

    test('may be behind a link that stays inside', async () => {
      await symlink('todo', join(storage, 'latest'))
      expect(await problem({ [key]: file().replace('/todo/', '/latest/') })).toBeNull()
    })

    test('must be one that can be read, which a link to itself is not', async () => {
      await rm(file())
      await symlink(file(), file())
      expect(await problem()).toBe(`${name} cannot be read`)
    })

    test('must be a file', async () => {
      expect(await problem({ [key]: join(storage, 'todo') })).toBe(`${name} is not a file`)
    })

    test('must be 256 MB at most', async () => {
      await truncate(file(), MAX_SERVED_BYTES + 1)
      expect(await problem()).toBe(`${name} is over 256 MB`)
    })
  })

  test('a storage folder that is a link is refused in the words of MOLDA’s own rule', async () => {
    const moved = join(temp, 'moved')
    await mkdir(moved)
    await rm(storage, { recursive: true })
    await symlink(moved, storage)
    await put(join(moved, 'todo', 'note.glb'), GLB)
    await put(join(moved, 'todo', 'note.refs.json'), JSON.stringify(MAP))
    expect(await problem()).toContain(`${storage} is a link, not a folder of MOLDA's own inside the project`)
  })

  test.each([
    ['empty', Buffer.alloc(0)],
    ['text', Buffer.from('solid cube\nendsolid cube\n')],
    ['the JSON of a .gltf', Buffer.from('{"asset":{"version":"2.0"}}')],
    ['the magic alone', Buffer.from('glTF')]
  ])('a .glb that is %s is no glTF binary', async (what, bytes) => {
    await put(glb, bytes)
    expect(await problem()).toBe(what === 'the magic alone' ? "the .glb's JSON cannot be read" : 'the .glb is not a glTF binary')
  })

  test.each([
    ['is no JSON', glbOf('{"nodes":')],
    ['is no object', glbOf('[]')],
    ['has nodes that are no list', glbOf('{"nodes":{}}')],
    ['is cut short', GLB.subarray(0, GLB.length - 8)],
    ['is not the first chunk', Buffer.concat([GLB.subarray(0, 16), Buffer.from('BIN\0'), GLB.subarray(20)])]
  ])('a .glb whose JSON chunk %s is refused', async (_what, bytes) => {
    await put(glb, bytes)
    expect(await problem()).toBe("the .glb's JSON cannot be read")
  })

  test('a ref map that is no JSON is refused', async () => {
    await put(refs, 'nodes: {}')
    expect(await problem()).toBe('the ref map is not JSON')
  })

  test('a ref map that does not read is refused with the first thing wrong', async () => {
    await put(refs, JSON.stringify({ ...MAP, format: 2 }))
    expect(await problem()).toBe('the ref map does not read: format must be 1')
    await put(refs, '[]')
    expect(await problem()).toBe('the ref map does not read: the ref map must be an object')
  })

  test('a ref map that names a node the file has no node of is refused, in its nodes and in its ranges', async () => {
    await put(refs, JSON.stringify({ ...MAP, nodes: { body: 'body', lid: 'lid' } }))
    expect(await problem()).toBe('the ref map names "lid", which the file has no node of')
    await put(refs, JSON.stringify({ ...MAP, ranges: [{ node: 'knob', from: 0, to: 1, ref: 'knob' }] }))
    expect(await problem()).toBe('the ref map names "knob", which the file has no node of')
    await put(refs, JSON.stringify({ ...MAP, nodes: { constructor: 'x' }, ranges: [] }))
    expect(await problem()).toBe('the ref map names "constructor", which the file has no node of')
  })

  test('a file with no nodes takes an empty ref map', async () => {
    await put(glb, glbOf('{"asset":{"version":"2.0"}}'))
    await put(refs, JSON.stringify({ format: 1, nodes: {}, ranges: [] }))
    expect(await problem()).toBeNull()
  })
})

describe('SceneDesk', () => {
  test('answers the content of an item it finds', async () => {
    const find = vi.fn(async () => ({ item, kind: kindOf(() => ({ glb, refs, version: 'v1' })) }))
    expect(await new SceneDesk(find).content(project, 'todo')).toMatchObject({ ok: true, version: 'v1' })
    expect(find).toHaveBeenCalledWith(project, 'todo')
  })

  test('answers why there is no item, and a search that fails, as problems', async () => {
    const none = new SceneDesk(async () => ({ problem: 'there is no item "lid"' }))
    expect(await none.content(project, 'lid')).toEqual({ ok: false, problem: 'there is no item "lid"' })
    const broken = new SceneDesk(async () => { throw new Error('the book is shut') })
    expect(await broken.content(project, 'lid')).toEqual({ ok: false, problem: 'the book is shut' })
  })

  test('tells whoever listens that the content of an item has changed, and one that throws stops none', () => {
    const desk = new SceneDesk(async () => ({ problem: 'none' }))
    const heard: unknown[] = []
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    desk.onChanged(() => { throw new Error('gone') })
    const off = desk.onChanged((change) => heard.push(change))
    desk.changed('p000000000000', 'todo')
    off()
    desk.changed('p000000000000', 'todo')
    expect(heard).toEqual([{ projectId: 'p000000000000', itemId: 'todo' }])
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })
})

describe('what main reads of what the scene draws', () => {
  test("is the glb's bytes with the ref map, once both are as the scene takes them", async () => {
    const desk = new SceneDesk(async () => ({ item, kind: kindOf(() => ({ glb, refs, version: 'v1' })) }))
    expect(await desk.drawing(project, 'todo')).toEqual({ ok: true, glb: GLB, refs: MAP })
  })

  test("is nothing, with the scene's words, for content that is refused or an item that is not there", async () => {
    const refusedBy = new SceneDesk(async () => ({ item, kind: kindOf() }))
    expect(await refusedBy.drawing(project, 'todo')).toEqual({ ok: false, problem: 'its kind draws nothing' })
    const none = new SceneDesk(async () => ({ problem: 'there is no item "lid"' }))
    expect(await none.drawing(project, 'lid')).toEqual({ ok: false, problem: 'there is no item "lid"' })
  })
})

describe("the space a content's .glb is in", () => {
  const said = async (space: unknown) => resolved({ space } as Partial<SceneContent>)

  test('goes to the window and to main with the content, and is left out where the toolkit says none', async () => {
    for (const space of ['gltf', 'mm-z-up'] as const) {
      expect(await said(space)).toMatchObject({ ok: true, space })
      const desk = new SceneDesk(async () => ({ item, kind: kindOf(() => ({ glb, refs, version: 'v1', space })) }))
      expect(await desk.drawing(project, 'todo')).toMatchObject({ ok: true, space })
    }
    expect(await said(undefined)).not.toHaveProperty('space')
  })

  test.each(['m-y-up', '', 4, null])('is refused in words when it is neither: %j', async (space) => {
    const words = "the toolkit answered a space that is neither 'mm-z-up' nor 'gltf'"
    expect(await said(space)).toEqual({ ok: false, problem: words })
    expect(await sceneProblem(project, item, { glb, refs, version: 'v1', space } as SceneContent)).toBe(words)
  })
})

describe("a content's legend", () => {
  const legend = { label: 'Height', unit: 'mm', min: 0, max: 42, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }

  test('goes to the window with the content, and is left out where the toolkit gives none', async () => {
    expect(await resolved({ legend })).toMatchObject({ ok: true, legend })
    expect(await resolved()).not.toHaveProperty('legend')
  })

  test("that breaks a rule draws nothing, in words, whether a kind's scene or a build's record holds it", async () => {
    const bad = { ...legend, ramp: [legend.ramp[0]!] }
    const words = "the scene's legend has 1 stop; it needs 2 to 16"
    expect(await resolved({ legend: bad })).toEqual({ ok: false, problem: words })
    expect(await sceneProblem(project, item, { glb, refs, version: 'v1', legend: bad })).toBe(words)
    const desk = new SceneDesk(async () => ({ item, kind: kindOf(() => ({ glb, refs, version: 'v1', legend: bad })) }))
    expect(await desk.drawing(project, 'todo')).toEqual({ ok: false, problem: words })
  })
})

describe("a build's alternates", () => {
  const kind: KindDef = { kind: 'note', name: 'Note', sources: ['*.md'], build: async () => ({ ok: true, verdict: 'made' }) }
  const legend = { label: 'Height', unit: 'mm', min: 0, max: 42, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }
  const deskOf = (alternates: unknown) =>
    new SceneDesk(async () => ({ item, kind }), () => ({ number: 3, scene: { glb, refs, version: 'b3', covers: true }, alternates: alternates as Alternate[] }))

  test('go to the window with the content, each with an address of its own, its space and its legend, and no ref map', async () => {
    const other = join(storage, 'todo', 'flat.glb')
    await put(other, GLB)
    const desk = deskOf([{ name: 'flat', label: 'As printed', content: { glb: other, version: 'f1', space: 'gltf', legend } }])
    expect(await desk.content(project, 'todo')).toMatchObject({
      ok: true,
      covers: true,
      alternates: [{ ok: true, name: 'flat', label: 'As printed', glb: 'molda-project://p000000000000/example/todo/flat.glb?v=f1', version: 'f1', space: 'gltf', legend }]
    })
    // What main reads of the item is its main content.
    expect(await desk.drawing(project, 'todo')).toEqual({ ok: true, glb: GLB, refs: MAP })
  })

  test('one whose file is not what it should be says why, and costs neither the content nor another', async () => {
    const desk = deskOf([
      { name: 'gone', label: 'Gone', content: { glb: join(storage, 'gone.glb'), version: '1' } },
      { name: 'away', label: 'Away', content: { glb: join(temp, 'x.glb'), version: '1' } },
      { name: 'flat', label: 'Flat', content: { glb, version: '1' } }
    ])
    expect(await desk.content(project, 'todo')).toMatchObject({
      ok: true,
      alternates: [
        { ok: false, name: 'gone', label: 'Gone', problem: 'the .glb is not there' },
        { ok: false, name: 'away', label: 'Away', problem: 'the .glb is not under .molda/example/' },
        { ok: true, name: 'flat' }
      ]
    })
  })

  test('are left out of an answer where there are none', async () => {
    expect(await deskOf(undefined).content(project, 'todo')).not.toHaveProperty('alternates')
  })
})

describe('sceneProblem', () => {
  const of = (content: unknown) => sceneProblem(project, item, content as SceneContent)

  test('is null for files that would be drawn', async () => {
    expect(await of({ glb, refs, version: 'v1' })).toBeNull()
  })

  test('says what is wrong with files that are gone or refused, and with what is no content', async () => {
    expect(await of({ glb: join(storage, 'gone.glb'), refs, version: 'v1' })).toBe('the .glb is not there')
    expect(await of({ glb, refs: join(temp, 'x.json'), version: 'v1' })).toBe('the ref map is not under .molda/example/')
    await put(refs, 'nonsense')
    expect(await of({ glb, refs, version: 'v1' })).toBe('the ref map is not JSON')
    expect(await of({ glb })).toBe('the toolkit did not answer a glb, a ref map and a version')
  })
})

describe('a kind that builds', () => {
  const buildKind = (): KindDef => ({
    kind: 'note', name: 'Note', sources: ['*.md'], build: async () => ({ ok: true, verdict: 'made' }),
    // Never asked: what is drawn is what the last good build answered.
    scene: () => {
      throw new Error('asked')
    }
  })
  const record = (number: number, scene: SceneContent | null) => (scene ? { number, scene } : null)
  const deskOver = (built: () => SceneContent | null) => {
    const asked: string[] = []
    const desk = new SceneDesk(async () => ({ item, kind: buildKind() }), (projectId, itemId) => (asked.push(`${projectId} ${itemId}`), record(3, built())))
    return { desk, asked }
  }

  test("draws the scene of the item's newest ok record, in the window and for what main reads", async () => {
    const { desk, asked } = deskOver(() => ({ glb, refs, version: 'b3' }))
    // With the number of the build it is of, which the window sends back with a pick.
    expect(await desk.content(project, 'todo')).toEqual({ ok: true, glb: 'molda-project://p000000000000/example/todo/note.glb?v=b3', refs: MAP, version: 'b3', build: 3 })
    expect(await desk.drawing(project, 'todo')).toEqual({ ok: true, glb: GLB, refs: MAP })
    expect(asked).toEqual(['p000000000000 todo', 'p000000000000 todo'])
  })

  test('draws the scene of the build it is asked for, and says which build drew nothing', async () => {
    const asked: unknown[] = []
    const desk = new SceneDesk(
      async () => ({ item, kind: buildKind() }),
      (_projectId, _itemId, build) => (asked.push(build), record(2, build === 2 ? { glb, refs, version: 'b2' } : null))
    )
    expect(await desk.content(project, 'todo', 2)).toMatchObject({ ok: true, version: 'b2' })
    expect(await desk.content(project, 'todo', 3)).toEqual({ ok: false, problem: 'build #3 drew nothing', empty: true })
    expect(asked).toEqual([2, 3])
  })

  test('with no such scene draws nothing, and its own `scene` is never asked', async () => {
    const { desk } = deskOver(() => null)
    expect(await desk.content(project, 'todo')).toEqual({ ok: false, problem: 'there is nothing to draw yet', empty: true })
    expect(await desk.drawing(project, 'todo')).toEqual({ ok: false, problem: 'there is nothing to draw yet', empty: true })
  })

  test('says what is wrong when the files of that scene are gone or refused', async () => {
    const { desk } = deskOver(() => ({ glb: join(storage, 'gone.glb'), refs, version: 'b3' }))
    expect(await desk.content(project, 'todo')).toEqual({ ok: false, problem: 'the .glb is not there' })
    const odd = deskOver(() => ({ glb }) as SceneContent)
    expect(await odd.desk.content(project, 'todo')).toEqual({ ok: false, problem: 'the toolkit did not answer a glb, a ref map and a version' })
  })
})
