// The example toolkit's side in the app's main process, and the template for a new one. It imports the SDK's types
// only: all it reaches the app through is the host `activate` is handed.

import { createHash } from 'node:crypto'
import { copyFile, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Adopted, BuildAnswer,BuildContext, Description, Feature, ItemInfo, MainHost, Need, ProjectRef, ReadinessCheck, Ref, Surface } from '@molda/sdk'
import { z } from 'zod'
import { registerExports } from './exports'
import { registerLibrary } from './library'
import { lineEngine } from './lines'
import { registerTally } from './tally'

/** What the example publishes: a toolkit that lists it in `dependsOn` has it from `host.use('example')`. */
export interface ExampleApi {
  /** How many words a text has: what stands between its spaces and line ends. */
  wordCount(text: string): number
}

const api: ExampleApi = { wordCount: (text) => text.split(/\s+/).filter(Boolean).length }

/** Started at the first call that needs it. */
let engine: ReturnType<typeof lineEngine> | undefined

/** The title of a note: the first `# ` line of its `note.md`; null when there is none to read. */
async function titleOf(item: ItemInfo): Promise<string | null> {
  const text = await readFile(join(item.dir, 'note.md'), 'utf8').catch(() => '')
  return /^# +(.*\S)/m.exec(text)?.[1] ?? null
}

/** What is known of a note: the note itself, and its title, which `<item>/title` names. */
async function describeNote(ref: Ref, item: ItemInfo): Promise<Description | null> {
  if (ref !== item.id && ref !== `${item.id}/title` && ref !== `${item.id}/front`) return null
  const title = await titleOf(item)
  if (title === null) return null
  if (ref === `${item.id}/front`) return { label: `Front of ${item.id}`, line: 'The front face of the sheet, an alias of the ref map' }
  return ref === item.id
    ? { label: `Note ${item.id}`, line: `A note titled ${title}` }
    : { label: `Title of ${item.id}`, line: `The title: ${title}` }
}

/** An item's id, by the app's rule: nothing it takes leads out of the project's folder. */
const ITEM_ID = /^[a-z][a-z0-9-]{0,39}$/

/**
 * What the UI's `read` is answered: the text of an item's note, and, from an app that reads sources (SDK 1.3), the
 * SHA-256 of its bytes, which a change of it is made over.
 */
async function readNote(host: MainHost, body: unknown, project: ProjectRef | null): Promise<{ text: string; sha256?: string }> {
  const item = (body as { item?: unknown } | null)?.item
  if (typeof item !== 'string' || !ITEM_ID.test(item)) throw new Error('read takes the id of an item')
  if (!project) throw new Error('no project is open')
  if (host.items.readSource) {
    return host.items.readSource(project, item, 'note.md').catch((e: unknown) => {
      throw new Error(`${item} has no note.md to read: ${e instanceof Error ? e.message : String(e)}`)
    })
  }
  const text = await readFile(join(project.dir, item, 'note.md'), 'utf8').catch(() => {
    throw new Error(`${item} has no note.md to read`)
  })
  return { text }
}

/** A note's text with its title, the first `# ` line, as `title`; a note with none gets one at its top. */
export function withTitle(text: string, title: string): string {
  return /^# .*$/m.test(text) ? text.replace(/^# .*$/m, () => `# ${title}`) : `# ${title}\n${text}`
}

/**
 * What the UI's `retitle` does, in the press of the panel's "Set title": the note's title set to what the person
 * typed, written by the app for them over the bytes the panel read (`was`). Nothing else of the note changes.
 */
async function retitle(host: MainHost, body: unknown, project: ProjectRef | null): Promise<{ sha256: string }> {
  const { item, title, was } = (body ?? {}) as { item?: unknown; title?: unknown; was?: unknown }
  if (typeof item !== 'string' || !ITEM_ID.test(item)) throw new Error('retitle takes the id of an item')
  if (typeof title !== 'string' || !/^[^\r\n]{1,120}$/.test(title.trim())) throw new Error('A title is one line of 1 to 120 characters')
  if (typeof was !== 'string') throw new Error('retitle takes the SHA-256 the panel read')
  if (!project) throw new Error('no project is open')
  const { readSource, writeSource } = host.items
  if (!readSource || !writeSource) throw new Error('Setting a title here needs a MOLDA whose SDK is 1.3 or later')
  const now = await readSource(project, item, 'note.md')
  // The app refuses too; said here first, in the panel's words.
  if (now.sha256 !== was) throw new Error(`${item}'s note.md changed since the panel read it: it shows it again`)
  return writeSource(project, item, { path: 'note.md', text: withTitle(now.text, title.trim()), was })
}

/** The one shared file a note reads, by its path from the project's folder (`shared` of the kind). */
const FOOTER = 'common/footer.md'

/**
 * Builds a note, into the build's own folder: the text, which the note's check reads, and what the scene draws of it,
 * the toolkit's two assets. A toolkit that makes something of its sources would run its engine here. A version is of
 * what is drawn, so the window reads it again only when that changes. A note with a title also has an alternate, the
 * title laid beside the sheet: another content of the same build, to look at in the note's own view.
 */
async function buildNote(host: MainHost, item: ItemInfo, { project, out, sources, shared, signal }: BuildContext): Promise<BuildAnswer> {
  // `sources` is what the app hashed for this build: a build reads no other file of the item.
  if (!('note.md' in sources)) return { ok: false, verdict: `${item.id} has no note.md.` }
  const text = await readFile(join(item.dir, 'note.md'), { encoding: 'utf8', signal })
  // The project's footer is shared by all its notes: `shared` says it is there, and a change to it builds them all.
  const footer = FOOTER in shared ? await readFile(join(project.dir, FOOTER), { encoding: 'utf8', signal }) : ''
  await writeFile(join(out, 'note.md'), footer === '' ? text : `${text}\n${footer}`, { signal })
  /** Copies assets into the build's folder: their paths there, in order, and the version of them together. */
  const copy = async (...names: string[]): Promise<{ paths: string[]; version: string }> => {
    const hash = createHash('sha256')
    const paths: string[] = []
    for (const name of names) {
      // In `dist/`, which a packed toolkit has whole: what is read at run time has to be in what is packed.
      const data = await readFile(join(host.toolkit.dir, 'dist', 'assets', name), { signal })
      hash.update(data)
      await writeFile(join(out, name), data, { signal })
      paths.push(join(out, name))
    }
    return { paths, version: hash.digest('hex').slice(0, 16) }
  }
  const { paths: [glb, refs], version } = await copy('note.glb', 'note.refs.json')
  const answer: BuildAnswer = { ok: true, verdict: 'Made the note.', scene: { glb: glb!, refs: refs!, version } }
  if (!/^# +.*\S/m.test(text)) return answer
  const apart = await copy('note-apart.glb')
  return { ...answer, alternates: [{ name: 'apart', label: 'Title apart', content: { glb: apart.paths[0]!, version: apart.version } }] }
}

/** What follows `<item>/` in a note's refs. Each names the same thing in every build. */
const NOTE_REFS = ['title', 'body', 'face', 'hole']
/** The most a clip takes of its file. */
const CLIP_BYTES = 1024 * 1024

/**
 * A face by its number, which does not last: a toolkit that numbers faces numbers them anew at each build. The note's
 * numbers are made up, so that what carrying a ref does can be seen: face 1 becomes 2, 2 stays, and any other has no like.
 */
const NUMBERED_FACE = /^face-\d+$/
const FACES_AFTER = new Map([['face-1', 'face-2'], ['face-2', 'face-2']])

/** Each ref of one build as its like in a later one. A toolkit would compare what the two builds left in their folders. */
async function carryNote(refs: Ref[], item: ItemInfo): Promise<Record<Ref, Ref | null>> {
  return Object.fromEntries(
    refs.map((ref) => {
      const like = FACES_AFTER.get(ref.slice(item.id.length + 1))
      return [ref, like === undefined ? null : `${item.id}/${like}`]
    })
  )
}

/**
 * What a ref of a note has for the app's link checks, in the item's frame (mm, Z up): the note is a box, with its face
 * on top and a hole through its middle. A toolkit whose items differ would read these from `ctx.build.out`.
 */
function noteFeatures(ref: Ref, item: ItemInfo): Feature[] | null {
  if (ref === item.id) return [{ type: 'box', min: [0, 0, 0], max: [40, 30, 2] }]
  const rest = ref.startsWith(`${item.id}/`) ? ref.slice(item.id.length + 1) : ''
  if (rest === 'face' || NUMBERED_FACE.test(rest)) return [{ type: 'outline', points: [[0, 0, 2], [40, 0, 2], [40, 30, 2], [0, 30, 2]], normal: [0, 0, 1] }]
  if (ref === `${item.id}/hole`) return [{ type: 'axis', at: [20, 15, 0], direction: [0, 0, 1] }]
  return null
}

/** The sheet's front face, as the ref map names it (`noteAssets.mjs`): the face by its number, and its alias. */
const FRONT = ['F2', 'front']
/** How deep the sheet is behind that face, mm. */
const DEPTH = 30

/**
 * What face a ref of a note is, in the item's frame, which makes a size measured on it exact: the sheet's front face, by
 * either name, and the face on top. A note is the same in every build; a toolkit whose items differ would read these
 * from `ctx.build.out`.
 */
function noteSurface(ref: Ref, item: ItemInfo): Surface | null {
  const rest = ref.startsWith(`${item.id}/`) ? ref.slice(item.id.length + 1) : ''
  if (FRONT.includes(rest)) return { type: 'plane', at: [0, -15, 1], normal: [0, -1, 0] }
  if (rest === 'face') return { type: 'plane', at: [0, 0, 2], normal: [0, 0, 1] }
  return null
}

/** A name as a word of lines: lower case, each run of anything but letters and digits one `-`, none at the ends. */
const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/**
 * What a note needs, as its `note.md` says in the build: each line `need: <count> <name>` is something to buy, which
 * `example:<name as a word>` names in any item, so that whoever adds the needs of several up counts it once. It is
 * about the note's body.
 */
async function needsOfNote(item: ItemInfo, out: string, signal: AbortSignal): Promise<Need[]> {
  const text = await readFile(join(out, 'note.md'), { encoding: 'utf8', signal }).catch(() => '')
  const needs: Need[] = []
  for (const line of text.split('\n')) {
    const [, count, name] = /^need:\s*(\d+(?:\.\d+)?)\s+(\S.*)$/.exec(line.trimEnd()) ?? []
    if (count === undefined || name === undefined) continue
    const word = slug(name)
    // A name with no letter or digit has no word: the line is left out, as the app would leave one with no key.
    if (word !== '') needs.push({ key: word, same: `example:${word}`, group: 'buy', count: Number(count), name, ref: `${item.id}/body` })
  }
  return needs
}

/** Waits this long, or no longer once the signal aborts. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    const over = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', over)
      done()
    }
    const timer = setTimeout(over, ms)
    signal.addEventListener('abort', over, { once: true })
    if (signal.aborted) over()
  })

/** A text file's content; null for one that is not there to read. */
const textOf = (path: string, signal: AbortSignal): Promise<string | null> => readFile(path, { encoding: 'utf8', signal }).catch(() => null)

/**
 * A kind of shelf entry, a snippet: a folder with a `snippet.md`, whose first `# ` line names it and whose words under the
 * title say what it is. A copy of one goes into a note's `shelf/` folder, one folder to an entry.
 */
function registerShelf(host: MainHost): void {
  host.shelf.registerKind({
    kind: 'snippet',
    name: 'Snippet',
    into: ['note'],
    read: async (dir, { signal }) => {
      const text = await textOf(join(dir, 'snippet.md'), signal)
      if (text === null) return null
      const name = /^# +(.*\S)/m.exec(text)?.[1] ?? 'A snippet'
      // Every word under the title, as written: its blank lines and `- ` lines are left for the host to shape.
      const lines = text.split('\n').map((one) => one.trim())
      const title = lines.findIndex((one) => /^# +\S/.test(one))
      const line = lines.slice(title + 1).filter((one) => !one.startsWith('#')).join('\n').trim()
      return { name, line: line || name, problems: line ? [] : ['It says nothing under its title.'] }
    },
    place: (entry) => `shelf/${entry.id}`,
    // A snippet with a `snippet.svg` shows it; any other shows the toolkit's own `.glb`, which MOLDA draws.
    preview: async (dir, out, signal) => {
      const drawing = await readFile(join(dir, 'snippet.svg'), { signal }).catch(() => null)
      if (drawing !== null) {
        await writeFile(join(out, 'preview.svg'), drawing, { signal })
        return { image: join(out, 'preview.svg') }
      }
      await copyFile(join(host.toolkit.dir, 'dist', 'assets', 'note.glb'), join(out, 'preview.glb'))
      return { glb: join(out, 'preview.glb') }
    }
  })
}

/**
 * What a line of `notes.txt` says of a note: `<id>: <words>` is a decision of the person's, `<id> pin: <words>` a pin,
 * and `<id> says <word>: <words>` a requirement of the agent's that the note says that word. Other lines say nothing.
 */
function saidOfNotes(text: string, ids: ReadonlySet<string>): Pick<Adopted, 'entries' | 'marks'> {
  const entries: Adopted['entries'] = []
  const marks: Adopted['marks'] = []
  for (const line of text.split('\n')) {
    const [, item, how, words] = /^([a-z][a-z0-9-]*)( pin| says [^:]+)?: *(.*\S)/.exec(line) ?? []
    if (item === undefined || words === undefined || !ids.has(item)) continue
    // On the middle of the note's face.
    if (how === ' pin') marks.push({ item, note: words, anchor: { in: 'scene', ref: item, point: [20, 15, 2] }, by: 'person' })
    else if (how) entries.push({ item, kind: 'requirement', text: words, by: 'agent', check: { check: 'says-words', params: { words: how.slice(' says '.length) } } })
    else entries.push({ item, kind: 'decision', text: words, by: 'person' })
  }
  return { entries, marks }
}

/**
 * A folder the example knows: one with a `notes.txt`, whose folders that hold a `note.md` are notes. Adopting it reads
 * the folder and writes only into the toolkit's storage, where it keeps a copy of `notes.txt`.
 */
function registerFolders(host: MainHost): void {
  host.folders.recognize(async (dir, { signal }) => {
    const told = await textOf(join(dir, 'notes.txt'), signal)
    if (told === null) return null
    const items: Array<{ id: string; kind: string }> = []
    const skipped: Array<{ folder: string; why: string }> = []
    const folders = (await readdir(dir, { withFileTypes: true })).filter((one) => one.isDirectory() && !one.name.startsWith('.'))
    for (const folder of folders.map((one) => one.name).sort()) {
      if ((await textOf(join(dir, folder, 'note.md'), signal)) === null) skipped.push({ folder, why: 'it has no note.md' })
      else if (!ITEM_ID.test(folder)) skipped.push({ folder, why: "its name is no item's id" })
      else items.push({ id: folder, kind: 'note' })
    }
    if (items.length === 0) return null
    const count = `${items.length} ${items.length === 1 ? 'note' : 'notes'}`
    return {
      says: `A folder of ${count}`,
      items,
      skipped,
      adopt: async (project, ctx) => {
        const text = (await textOf(join(project.dir, 'notes.txt'), ctx.signal)) ?? ''
        await writeFile(join(await host.storage.dir(project), 'notes.txt'), text, { signal: ctx.signal })
        return {
          ...saidOfNotes(text, new Set(items.map((item) => item.id))),
          // In a row, with room between them.
          frames: Object.fromEntries(items.map((item, at) => [item.id, { position: [at * 60, 0, 0], rotation: [0, 0, 0] }])),
          lines: [`Brought ${count} in, with what notes.txt says of them.`]
        }
      }
    }
  })
}

export function activate(host: MainHost): void {
  registerShelf(host)
  registerLibrary(host)
  registerFolders(host)

  // Published before `activate` returns, so that it is there when the toolkits that depend on this one start.
  host.provide(api)

  // What the UI asks with `host.call('read', { item })`: the window reads no file of the project's items itself.
  host.ui.handle('read', (body, { project }) => readNote(host, body, project))
  // And what it asks in the press of "Set title": the app writes the note for the person, and builds it after.
  host.ui.handle('retitle', (body, { project }) => retitle(host, body, project))

  // What `look` may ask of the text view's picture. A view that registers none takes no options.
  host.views.captureOptions('note', 'text', { lines: z.number().int().min(1).max(40).optional() })

  // A kind of item: what a new one's first files are, what its refs are, and what the scene draws of it.
  host.items.registerKind({
    kind: 'note',
    name: 'Note',
    create: (item) => ({ 'note.md': `# ${item.id}\n` }),
    describe: describeNote,
    // The files a note is built from: a change to one starts a build. What the last good build answered is drawn.
    sources: ['note.md'],
    // Files of the project's folder that every note is built from, which are not in any note's folder.
    shared: ['common/*.md'],
    build: (item, ctx) => buildNote(host, item, ctx),
    lasting: (rest) => NOTE_REFS.includes(rest),
    carry: (refs, item) => carryNote(refs, item),
    features: async (ref, item) => noteFeatures(ref, item),
    // What makes a size the person measures on a note exact (SDK 1.5). An older MOLDA ignores it.
    surface: async (ref, item) => noteSurface(ref, item),
    // What the note needs, for a tally or the agent to add up (SDK 1.4).
    needs: (item, { build, signal }) => needsOfNote(item, build.out, signal)
  })

  // A kind made from one file the person picks, in the host's own New item form (`createPick`).
  host.items.registerKind({
    kind: 'clip',
    name: 'Clip',
    createInput: { source: z.string().describe('The text file to start from') },
    createPick: { key: 'source', title: 'Choose a text file', extensions: ['txt', 'md'] },
    create: async (_item, { input, picked }) => {
      const path = String(input.source)
      if ((await stat(path)).size > CLIP_BYTES) throw new Error('That file is over 1 MB, which is too much for a clip.')
      // `picked.json` says what `create` was told: whether the person chose the file in the host's dialog.
      return { 'clip.md': await readFile(path, 'utf8'), 'picked.json': `${JSON.stringify({ picked: picked === true })}\n` }
    }
  })

  // A kind whose items start as references: something that is there and is not made here, such as a bench or a room,
  // kept as an item so that others can be checked against it. It is built like a note. `startsAsReference` says only
  // where a new item starts: `item_new`'s `reference` argument overrides it, and the person or the agent may change it.
  host.items.registerKind({
    kind: 'fixture',
    name: 'Fixture',
    startsAsReference: true,
    create: (item) => ({ 'note.md': `# ${item.id}\n` }),
    sources: ['note.md'],
    build: (item, ctx) => buildNote(host, item, ctx)
  })

  // A kind that draws nothing: it adds up what other items need (`tally.ts`).
  registerTally(host)

  // A requirement of a note that the toolkit can check, read from the item's newest good build.
  host.brief.registerCheck({
    id: 'says-words',
    kind: 'note',
    name: 'Says words',
    description: 'Passes when the text of the note holds `words`, as they are written.',
    input: { words: z.string().min(1) },
    run: async (_item, { words }, { build, signal }) => {
      const text = await readFile(join(build.out, 'note.md'), { encoding: 'utf8', signal })
      return text.includes(words)
        ? { state: 'passing', words: `Passing, the note says "${words}"` }
        : { state: 'failing', words: `Failing, the note does not say "${words}"` }
    }
  })

  // And one a size can be kept as: `fromSize` (SDK 1.5) says which params hold what the person measured, so that a wall
  // measured from a note's front face is checked at each build. Of any other size it answers null.
  host.brief.registerCheck({
    id: 'depth',
    kind: 'note',
    name: 'Depth',
    description: 'Passes when the note is `mm` deep from its front face to its back, give or take `tolerance`.',
    input: { mm: z.number().positive(), tolerance: z.number().min(0) },
    fromSize: ({ measure, a }, { target, tolerance = 0.1 }) =>
      measure === 'wall' && FRONT.includes(a.ref.slice(a.ref.indexOf('/') + 1)) ? { mm: target, tolerance } : null,
    run: async (_item, { mm, tolerance }) => {
      const found = `${DEPTH.toFixed(2)} mm from front to back`
      return Math.abs(DEPTH - mm) <= tolerance
        ? { state: 'passing', words: `Passing, ${found}`, value: DEPTH }
        : { state: 'failing', words: `Failing, ${found}, not ${mm.toFixed(2)} mm`, value: DEPTH }
    }
  })

  host.readiness.register(async () => {
    const checks: ReadinessCheck[] = [{ id: 'node', label: 'Node is here', ok: true, found: process.version }]
    // A switch that shows what the app does with a toolkit that is not ready.
    if (process.env.MOLDA_EXAMPLE_MISSING === '1') {
      checks.push({ id: 'thing', label: 'The thing was not found', ok: false, fix: 'Unset MOLDA_EXAMPLE_MISSING, then check again.' })
    }
    return checks
  })

  // The agent sees these as `mcp__molda__example_echo`, `mcp__molda__example_engine_ping` and
  // `mcp__molda__example_slow_count`.
  host.tools.register({
    name: 'echo',
    description: 'Says your text back. It shows that a tool of the example toolkit gets its input.',
    input: { text: z.string().max(2000) },
    run: ({ text }) => ({ text: `You said: ${text}` })
  })

  host.tools.register({
    name: 'engine_ping',
    description: "Asks the example toolkit's engine, a process of its own, to answer.",
    input: {},
    run: async () => {
      // `process.execPath` is the app's own Electron, which runs as Node when told to: nothing else is needed.
      engine ??= lineEngine(
        host.engine.start({
          command: [process.execPath, join(host.toolkit.dir, 'engine', 'echo.mjs')],
          env: { ELECTRON_RUN_AS_NODE: '1' }
        })
      )
      const { word } = await engine.request<{ word: string }>('ping')
      return { text: `The engine answered: ${word}` }
    }
  })

  // Long work is a job: the tool starts it and answers, so that no call of the agent's waits for it.
  host.tools.register({
    name: 'slow_count',
    description: 'Counts slowly on a note, as a long job the person can cancel. It shows what a job of a toolkit looks like. It answers at once.',
    input: { item: z.string().max(40), to: z.number().int().min(1).max(1000), every_ms: z.number().int().min(100).max(10_000).optional() },
    run: async ({ item, to, every_ms = 1000 }, { project }) => {
      // A job the host will not run, as a second one of an item, rejects here, and the tool refuses in its words. One
      // it accepts answers `{ done }` at once: how it ends the host tells the agent itself, so `done` is left alone.
      await host.jobs.run(project, { item, label: 'Counting' }, async (say, signal) => {
        for (let n = 1; n <= to; n++) {
          await pause(every_ms, signal)
          if (signal.aborted) return { verdict: `Cancelled at ${n - 1} of ${to}.` }
          say(`Counted ${n} of ${to}.`)
        }
        return { verdict: `Counted to ${to}.` }
      })
      return { text: `Counting to ${to} on ${item}. The next prompt says how it ended, and the jobs tool how it stands.` }
    }
  })

  // What the person takes out of the app from a build of a note (`exports.ts`).
  registerExports(host)

  host.session.contribute({ promptContext: () => 'The example toolkit is loaded.' })
}

export async function deactivate(): Promise<void> {
  const running = engine
  engine = undefined
  await running?.dispose()
}
