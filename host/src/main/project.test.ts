import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { MAX_PROJECT_NAME } from '../shared/projectName'
import { briefDesk, type BriefDeskDeps } from './brief/desk'
import { BriefStore } from './brief/store'
import { Notices } from './notices'
import { openedHolder } from './opened'
import { ProjectRefused, createProject, createWith, isFolderOf, type NewProjectDeps, projectOf } from './project'
import { ProjectBook } from './projectFile'

const made: string[] = []
const locked: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'molda-project-')))
  made.push(dir)
  return dir
}
/** A folder with these permissions until the test ends. */
const lock = (dir: string, mode: number): string => {
  chmodSync(dir, mode)
  locked.push(dir)
  return dir
}
/** The briefs of the test, which write some of what they keep with no one waiting. */
const briefs: BriefStore[] = []
afterEach(async () => {
  // Before the folders go: a write still under way would find its own file gone.
  for (const brief of briefs.splice(0)) for (let work = brief.writing(); work; work = brief.writing()) await work
  for (const dir of locked.splice(0)) chmodSync(dir, 0o755)
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** The refusal's message: it must be a ProjectRefused. */
async function refusal(what: Promise<unknown>): Promise<string> {
  const error = await what.then(
    () => {
      throw new Error('it was not refused')
    },
    (e: unknown) => e
  )
  expect(error).toBeInstanceOf(ProjectRefused)
  return (error as Error).message
}

// Permissions do not hold root back.
const asRoot = process.getuid?.() === 0

test('projectOf: id is p + 12 hex of the real path, the same through a symlink', async () => {
  const dir = temp()
  const real = join(dir, 'clip')
  mkdirSync(real)
  symlinkSync(real, join(dir, 'link'))
  const id = `p${createHash('sha256').update(real).digest('hex').slice(0, 12)}`
  expect(id).toMatch(/^p[0-9a-f]{12}$/)
  expect(await projectOf(real)).toEqual({ id, dir: real, name: 'clip' })
  expect(await projectOf(join(dir, 'link'))).toEqual({ id, dir: real, name: 'clip' })
  expect(await projectOf(`${real}/`)).toEqual({ id, dir: real, name: 'clip' })
})

test('isFolderOf: the open project by any of its paths, and no other folder', async () => {
  const dir = temp()
  mkdirSync(join(dir, 'clip'))
  mkdirSync(join(dir, 'lamp'))
  symlinkSync(join(dir, 'clip'), join(dir, 'link'))
  const open = await projectOf(join(dir, 'clip'))
  for (const same of ['clip', 'link', 'clip/', 'lamp/../clip']) expect([same, await isFolderOf(open, `${dir}/${same}`)]).toEqual([same, true])
  for (const other of ['lamp', 'gone']) expect([other, await isFolderOf(open, join(dir, other))]).toEqual([other, false])
})

test('the top of the disk has its path for a name where it can be opened at all', async () => {
  const { root } = parse(tmpdir())
  const opened = await projectOf(root).catch((e: unknown) => e)
  if (opened instanceof ProjectRefused) expect(opened.message).toContain(root)
  else expect(opened).toMatchObject({ dir: root, name: root })
})

test('projectOf writes nothing in the folder', async () => {
  const dir = temp()
  const before = statSync(dir).mtimeMs
  await projectOf(dir)
  expect(readdirSync(dir)).toEqual([])
  expect(statSync(dir).mtimeMs).toBe(before)
})

test('projectOf refuses a file, a missing folder and a path that is not a whole one, in words', async () => {
  const dir = temp()
  const file = join(dir, 'file')
  writeFileSync(file, '')
  expect(await refusal(projectOf(file))).toBe(`MOLDA cannot open ${file} as a project: it is a file, not a folder.`)
  expect(await refusal(projectOf(join(dir, 'gone')))).toBe(`MOLDA cannot open ${join(dir, 'gone')} as a project: it is not there.`)
  // Under a file, which is as good as not there.
  expect(await refusal(projectOf(join(file, 'sub')))).toContain('it is not there')
  expect(await refusal(projectOf('relative/folder'))).toBe('MOLDA cannot open relative/folder as a project: it is not a whole path.')
  expect(await refusal(projectOf(''))).toContain('it is not a whole path')
})

test('projectOf refuses a link that leads nowhere, or round in a circle', async () => {
  const dir = temp()
  symlinkSync(join(dir, 'gone'), join(dir, 'nowhere'))
  symlinkSync(join(dir, 'circle'), join(dir, 'circle'))
  expect(await refusal(projectOf(join(dir, 'nowhere')))).toContain('it is not there')
  expect(await refusal(projectOf(join(dir, 'circle')))).toContain(join(dir, 'circle'))
})

describe.skipIf(asRoot)('permissions', () => {
  test('projectOf refuses a folder it cannot read, and one inside a folder it cannot enter, in words', async () => {
    const dir = temp()
    mkdirSync(join(dir, 'closed'))
    lock(join(dir, 'closed'), 0o000)
    expect(await refusal(projectOf(join(dir, 'closed')))).toBe(`MOLDA cannot open ${join(dir, 'closed')} as a project: it cannot be read.`)
    mkdirSync(join(dir, 'outer', 'inner'), { recursive: true })
    lock(join(dir, 'outer'), 0o000)
    expect(await refusal(projectOf(join(dir, 'outer', 'inner')))).toContain('it cannot be read')
  })

  test('projectOf refuses a folder it cannot write in, in words', async () => {
    const dir = temp()
    mkdirSync(join(dir, 'sealed'))
    lock(join(dir, 'sealed'), 0o555)
    expect(await refusal(projectOf(join(dir, 'sealed')))).toBe(`MOLDA cannot open ${join(dir, 'sealed')} as a project: it cannot be written in.`)
  })

  test('createProject refuses a parent that is not writable, and makes nothing', async () => {
    const parent = lock(temp(), 0o555)
    expect(await refusal(createProject(parent, 'clip'))).toBe(`MOLDA cannot make a project in ${parent}: it cannot be written in.`)
    expect(readdirSync(parent)).toEqual([])
  })

  test('createProject refuses a parent that cannot be read, and an empty folder that cannot be written in', async () => {
    const parent = lock(temp(), 0o333)
    expect(await refusal(createProject(parent, 'clip'))).toContain('it cannot be read')
    const other = temp()
    mkdirSync(join(other, 'sealed'))
    lock(join(other, 'sealed'), 0o555)
    expect(await refusal(createProject(other, 'sealed'))).toContain('it cannot be written in')
  })
})

describe('createProject', () => {
  test('makes <parent>/<name>, empty, and answers with the project it is', async () => {
    const parent = temp()
    const project = await createProject(parent, 'clip')
    expect(project).toEqual(await projectOf(join(parent, 'clip')))
    expect(project.name).toBe('clip')
    expect(readdirSync(join(parent, 'clip'))).toEqual([])
    expect(readdirSync(parent)).toEqual(['clip'])
  })

  test('takes a folder of that name that is there and empty', async () => {
    const parent = temp()
    mkdirSync(join(parent, 'clip'))
    expect((await createProject(parent, 'clip')).dir).toBe(join(parent, 'clip'))
  })

  test("takes a folder that holds Finder's own files and nothing else, and leaves them", async () => {
    const parent = temp()
    mkdirSync(join(parent, 'clip'))
    writeFileSync(join(parent, 'clip', '.DS_Store'), 'Finder')
    writeFileSync(join(parent, 'clip', '._notes'), 'Finder')
    expect((await createProject(parent, 'clip')).dir).toBe(join(parent, 'clip'))
    expect(readdirSync(join(parent, 'clip')).sort()).toEqual(['.DS_Store', '._notes'])
  })

  test('through a link to the parent, answers with the real path', async () => {
    const dir = temp()
    mkdirSync(join(dir, 'parent'))
    symlinkSync(join(dir, 'parent'), join(dir, 'link'))
    expect((await createProject(join(dir, 'link'), 'clip')).dir).toBe(join(dir, 'parent', 'clip'))
  })

  test.each(['', '.', '..', '../out', 'a/b', '.hidden', '-x', 'two words', 'x'.repeat(MAX_PROJECT_NAME + 1)])(
    'refuses the name %j and makes nothing, inside the parent or out of it', async (name) => {
      const dir = temp()
      const parent = join(dir, 'parent')
      mkdirSync(parent)
      await refusal(createProject(parent, name))
      expect(readdirSync(dir)).toEqual(['parent'])
      expect(readdirSync(parent)).toEqual([])
    })

  test('says what projectName.ts says of a name', async () => {
    expect(await refusal(createProject(temp(), 'two words'))).toBe('A name has only letters, digits, `-` and `_`.')
  })

  test('refuses an existing folder that is not empty, even of hidden files only, and leaves it alone', async () => {
    const parent = temp()
    mkdirSync(join(parent, 'clip', '.git'), { recursive: true })
    expect(await refusal(createProject(parent, 'clip'))).toBe('A folder `clip` is there already, and it is not empty.')
    expect(readdirSync(join(parent, 'clip'))).toEqual(['.git'])
  })

  test('refuses a name that something else holds: a file, a link, a folder in another case', async () => {
    const parent = temp()
    const elsewhere = temp()
    writeFileSync(join(parent, 'file'), 'kept')
    symlinkSync(elsewhere, join(parent, 'link'))
    mkdirSync(join(parent, 'Clip'))
    expect(await refusal(createProject(parent, 'file'))).toBe('A file `file` is there already.')
    // Even to an empty folder: the project would be made wherever the link leads.
    expect(await refusal(createProject(parent, 'link'))).toBe('A link `link` is there already.')
    expect(await refusal(createProject(parent, 'clip'))).toBe('A folder `Clip` is there already.')
    expect(readdirSync(parent).sort()).toEqual(['Clip', 'file', 'link'])
    expect(readdirSync(elsewhere)).toEqual([])
  })

  test('refuses a parent that is not there, is a file or is not a whole path, in words', async () => {
    const dir = temp()
    writeFileSync(join(dir, 'file'), '')
    expect(await refusal(createProject(join(dir, 'gone'), 'clip'))).toBe(`MOLDA cannot make a project in ${join(dir, 'gone')}: it is not there.`)
    expect(await refusal(createProject(join(dir, 'file'), 'clip'))).toContain('it is a file, not a folder')
    expect(await refusal(createProject('relative', 'clip'))).toContain('it is not a whole path')
    // A parent that is gone is not brought back.
    expect(readdirSync(dir)).toEqual(['file'])
  })

  test('of two made at once with one name, one is refused or both are the same empty folder', async () => {
    const parent = temp()
    const results = await Promise.allSettled([createProject(parent, 'clip'), createProject(parent, 'clip')])
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(ProjectRefused)
      else expect(result.value.dir).toBe(join(parent, 'clip'))
    }
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true)
  })
})

describe('createWith, the one way a project starts', () => {
  /** The real holder, book, brief and desk, with a session that is only written down. */
  async function starting(over: Partial<NewProjectDeps> = {}) {
    const parent = temp()
    const from = temp()
    for (const name of ['drawing.pdf', 'part.step', 'notes.txt']) writeFileSync(join(from, name), `the bytes of ${name}`)
    const notices = new Notices(() => {})
    let brief!: BriefStore
    const opened = openedHolder({
      openBook: async (project) => {
        const book = await ProjectBook.open(project, { notices, loadedToolkits: () => ['kit-a', 'kit-b', 'kit-c'] })
        await brief.open(project)
        return book
      },
      beforeClose: async () => {}
    })
    const openProject = (id: string) => (opened.project()?.id === id ? opened.project()! : undefined)
    const scopes = () => ({ items: new Set<string>(), links: new Set<string>() })
    brief = new BriefStore({ project: openProject, scopes, notices })
    briefs.push(brief)
    const desk = briefDesk({ project: openProject, openProject: () => opened.project(), brief, scopes, checker: { soon: vi.fn(), run: vi.fn() } } as unknown as BriefDeskDeps)
    const did: string[] = []
    const said: string[] = []
    const deps: NewProjectDeps = {
      opened,
      addWords: (id, words) => brief.add(id, { kind: 'words', scope: { on: 'project' }, text: words }, { by: 'person' }),
      addReferences: (id, paths) => desk.addReferences(id, { on: 'project' }, paths),
      asPrompt: (id, entryId) => brief.asPrompt(id, entryId),
      startSession: async (project) => {
        // The session is given what the file says by then, and the brief that is there.
        did.push(`start with ${opened.book()!.get().toolkits.join(',')} and ${brief.list(project.id).length} entries`)
        return { sessionId: 's1', status: 'starting' }
      },
      send: async (sessionId, text) => void did.push(`send ${sessionId} ${text}`),
      say: (_project, words) => said.push(words),
      ...over
    }
    const spec = { parent, name: 'lamp', words: 'A lamp for the desk', toolkits: ['kit-b'], files: ['drawing.pdf', 'notes.txt', 'part.step'].map((name) => join(from, name)) }
    return { parent, from, spec, deps, opened, brief, did, said }
  }

  test('makes the folder, switches those toolkits on, writes the words and the references, and gives the words to a new session', async () => {
    const { parent, spec, deps, opened, brief, did, said } = await starting()
    const project = await createWith(spec, deps)

    expect(project).toMatchObject({ dir: join(parent, 'lamp'), name: 'lamp' })
    expect(opened.project()).toEqual(project)
    expect(JSON.parse(readFileSync(join(project.dir, 'molda.json'), 'utf8')).toolkits).toEqual(['kit-b'])
    expect(brief.list(project.id).map(({ kind, scope, by, text }) => [kind, scope.on, by, text])).toEqual([
      ['words', 'project', 'person', 'A lamp for the desk'],
      ['reference', 'project', 'person', 'drawing.pdf'],
      ['reference', 'project', 'person', 'part.step']
    ])
    // The one that is refused is said by its name, and the rest are kept.
    expect(said).toEqual(['Only photos, PDFs and STEP files are references: notes.txt is none.'])
    expect(did).toEqual(['start with kit-b and 3 entries', 'send s1 A lamp for the desk'])
  })

  test('opens the folder as one the app has just made, of which no toolkit is asked', async () => {
    const { spec, deps, opened } = await starting()
    const open = vi.spyOn(opened, 'open')
    await createWith({ ...spec, files: [] }, deps)
    expect(open).toHaveBeenCalledWith(join(spec.parent, 'lamp'), { made: true })
  })

  test('does not list the words as new beside the prompt that is them; the references are new', async () => {
    const { spec, deps, opened, brief } = await starting()
    const news: string[][] = []
    // As a prompt's line takes it, while the words are being sent.
    deps.send = async () => void news.push(brief.takeNews(opened.project()!.id).changed.map((one) => one.text))
    await createWith(spec, deps)
    expect(news).toEqual([['drawing.pdf', 'part.step']])
    await brief.writing()
  })

  test('with a chat that does not take the words, they are still new to the next prompt', async () => {
    const { spec, deps, brief } = await starting({
      send: async () => {
        throw new Error('This session has ended')
      }
    })
    const project = await createWith({ ...spec, files: [] }, deps)
    expect(brief.takeNews(project.id).changed.map((one) => one.text)).toEqual(['A lamp for the desk'])
    await brief.writing()
  })

  test('with a chat that does not start, the project is made and the person is told where their words are', async () => {
    const { spec, deps, said, did, brief } = await starting({ startSession: async () => ({ refused: 'Claude Code was not found on PATH.' }) })
    const project = await createWith({ ...spec, files: [] }, deps)
    expect(brief.takeNews(project.id).changed.map((one) => one.text)).toEqual(['A lamp for the desk'])
    await brief.writing()
    expect(did).toEqual([])
    expect(said).toEqual(["The chat did not start: Claude Code was not found on PATH. Your words are in the project's brief."])
  })

  test.each([
    ['no words', { words: '   ' }, 'Say what you are making.'],
    ['words too long', { words: 'x'.repeat(2001) }, 'What you are making is at most 2000 characters, and this has 2001.'],
    ['a name that is none', { name: 'a/b' }, 'A name has only letters, digits, `-` and `_`.'],
    ['toolkits that are no list', { toolkits: 'kit-a' }, 'The toolkits of a new project are a list of ids.'],
    ['files that are no whole paths', { files: ['a.pdf'] }, 'The files of a new project are a list of files.']
  ])('refuses %s, and makes nothing', async (_what, over, words) => {
    const { parent, spec, deps, opened } = await starting()
    expect(await refusal(createWith({ ...spec, ...over } as never, deps))).toBe(words)
    expect(readdirSync(parent)).toEqual([])
    expect(opened.project()).toBeNull()
  })
})
