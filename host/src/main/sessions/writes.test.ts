// Which saves are Claude's: told by its tool calls, never by the clock of its turn.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClaudeWrites, surelyWritesNothing, type ToolCall } from './writes'

let dir: string
let doc: string
/** The ledger's clock, in ms: a file's mtime is set against it. */
let time: number
let writes: ClaudeWrites
const turn = { prompt: 'u7', conversation: 'c1' }

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'molda-writes-')))
  doc = join(dir, 'main.txt')
  // Far ahead of the real clock: the kernel stamps a file's ctime by that one, which no test can set, so to this
  // ledger every ctime is long past and the mtime a test sets is what counts.
  time = 4_000_000_000_000
  writes = new ClaudeWrites(() => time)
  save('first', time - 60_000)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** The file as saved by somebody at `at`. */
function save(content: string, at = time, file = doc): void {
  writeFileSync(file, content)
  utimesSync(file, at / 1000, at / 1000)
}

const call = (tool: string, input: unknown, id = 't1'): ToolCall => ({ session: 's1', project: 'p1', dir, id, tool, input, turn })
const edit = (id = 't1', file = doc) => call('Edit', { file_path: file }, id)
const bash = (command: string, id = 't1') => call('Bash', { command }, id)
const by = (file = doc) => writes.by('p1', file)

describe("a save is Claude's when a tool of its wrote the file", () => {
  it('is nobody but the person\'s with no tool call, whatever the turn does', () => {
    expect(by()).toBeUndefined()
  })

  it.each(['Write', 'Edit', 'MultiEdit'])('is its while its %s of that file runs, with the turn', (tool) => {
    writes.began(call(tool, { file_path: doc }))
    save('claude')
    expect(by()).toEqual({ turn })
  })

  it('says it was Claude even where no prompt can be named', () => {
    writes.began({ ...edit(), turn: undefined })
    expect(by()).toEqual({})
  })

  it('is not another file, nor another project', () => {
    writes.began(edit())
    expect(by(join(dir, 'extra.py'))).toBeUndefined()
    expect(writes.by('p2', doc)).toBeUndefined()
  })

  it('takes a path from the project folder, and through a link', () => {
    symlinkSync(doc, join(dir, 'linked.py'))
    writes.began(call('Write', { file_path: 'linked.py' }))
    expect(by()).toEqual({ turn })
  })

  it('is still its after the tool ended, while the file is as the tool left it, however late the save is heard', () => {
    writes.began(edit())
    save('claude')
    writes.ended('s1', 't1', true)
    writes.over('s1')
    time += 10_000
    expect(by()).toEqual({ turn })
  })

  it("is the person's once they save over what the tool left", () => {
    writes.began(edit())
    save('claude')
    writes.ended('s1', 't1', true)
    time += 5
    save('mine now', time)
    expect(by()).toBeUndefined()
  })

  it('keeps what the tool left when the same call is told ended twice (its hook, then its result)', () => {
    writes.began(edit())
    save('claude')
    writes.ended('s1', 't1', true)
    time += 50
    save('mine now', time)
    writes.ended('s1', 't1', true)
    expect(by()).toBeUndefined()
  })

  it('wrote nothing when the tool failed', () => {
    writes.began(edit())
    writes.ended('s1', 't1', false)
    expect(by()).toBeUndefined()
  })

  it("is the person's while the tool waits for their answer, and Claude's once they allow it", () => {
    writes.began(edit())
    writes.waits('s1', 't1')
    save('mine, while the card waits')
    expect(by()).toBeUndefined()
    writes.allowed('s1', 't1')
    save('claude')
    expect(by()).toEqual({ turn })
  })

  it('writes nothing when they refuse it', () => {
    writes.began(edit())
    writes.waits('s1', 't1')
    writes.refused('s1', 't1')
    save('mine')
    expect(by()).toBeUndefined()
  })

  it('drops a call still waiting when the turn is over, and ends one still running as it stands', () => {
    writes.began(edit('t1'))
    writes.waits('s1', 't1')
    writes.over('s1')
    expect(by()).toBeUndefined()
    writes.began(edit('t2'))
    save('claude')
    writes.over('s1')
    expect(by()).toEqual({ turn })
    time += 5
    save('mine', time)
    expect(by()).toBeUndefined()
  })

  it("ends only the calls of the session that is over", () => {
    writes.began(edit())
    writes.over('s2')
    save('claude')
    expect(by()).toEqual({ turn })
  })

  it('takes no notice of a tool that writes no file', () => {
    writes.began(call('Read', { file_path: doc }))
    expect(by()).toBeUndefined()
  })
})

describe('a file a write or an edit named', () => {
  const named = (file = doc) => writes.named('p1', file)

  it.each(['Write', 'Edit', 'MultiEdit'])('is named by a %s while it runs and while the file is as it left it, with the turn', (tool) => {
    writes.began(call(tool, { file_path: doc }))
    expect(named()).toEqual({ turn })
    save('claude')
    writes.ended('s1', 't1', true)
    writes.over('s1')
    time += 10_000
    expect(named()).toEqual({ turn })
  })

  it('is not once somebody else saves over it, nor another file, nor another project', () => {
    writes.began(edit())
    save('claude')
    writes.ended('s1', 't1', true)
    expect(named(join(dir, 'extra.py'))).toBeUndefined()
    expect(writes.named('p2', doc)).toBeUndefined()
    time += 5
    save('mine now', time)
    expect(named()).toBeUndefined()
  })

  it('is not by a command, which names no file, nor by a tool of another server that does', () => {
    writes.began(bash('make'))
    save('made')
    expect(named()).toBeUndefined()
    writes.ended('s1', 't1', true)
    writes.began(call('mcp__other__save', { path: doc }, 't2'))
    expect(named()).toBeUndefined()
    save('saved')
    writes.ended('s1', 't2', true)
    expect(named()).toBeUndefined()
  })

  it('is not by one that waits for the person, nor by one that failed', () => {
    writes.began(edit())
    writes.waits('s1', 't1')
    expect(named()).toBeUndefined()
    writes.allowed('s1', 't1')
    writes.ended('s1', 't1', false)
    expect(named()).toBeUndefined()
  })
})

describe("a tool of an MCP server of the person's own", () => {
  const other = (input: unknown, tool = 'mcp__files__edit_file') => call(tool, input)

  it('is taken to write the files its input names, and no other', () => {
    writes.began(other({ path: doc, edits: [{ oldText: 'a', newText: 'b' }] }))
    save('claude')
    expect(by()).toEqual({ turn })
    expect(by(join(dir, 'extra.txt'))).toBeUndefined()
    // A bare word with no folder and no ending is not read as a file.
    expect(by(join(dir, 'b'))).toBeUndefined()
    writes.ended('s1', 't1', true)
    expect(by()).toEqual({ turn })
  })

  it('finds a file named in a list or a nested input, from the project folder, whatever kind of file it is', () => {
    writes.began(other({ files: [{ file: 'main.txt' }, { file: 'sub/data.json' }, { file: 'sub/Makefile' }] }))
    save('claude')
    expect(by()).toEqual({ turn })
    expect(by(join(dir, 'sub', 'data.json'))).toEqual({ turn })
    expect(by(join(dir, 'sub', 'Makefile'))).toEqual({ turn })
  })

  it('claims nothing when it names no file', () => {
    writes.began(other({ query: 'how to save main.txt safely', url: 'http://x/main.txt', text: 'first\nmain.txt' }, 'mcp__docs__search'))
    save('mine')
    expect(by()).toBeUndefined()
  })

  it("claims nothing for a tool of MOLDA's own", () => {
    writes.began(other({ path: doc }, 'mcp__molda__project'))
    save('mine')
    expect(by()).toBeUndefined()
  })
})

describe('a Bash, whose files cannot be read from its command', () => {
  it('is taken to have written a file saved while it runs', () => {
    writes.began(bash('python gen'))
    time += 2000
    save('generated')
    expect(by()).toEqual({ turn })
  })

  it('did not write a file that was last saved before it began', () => {
    save('mine', time - 500)
    writes.began(bash('python gen'))
    expect(by()).toBeUndefined()
  })

  it('keeps what was saved while it ran once it has ended, failed or not, and nothing saved after', () => {
    writes.began(bash('python gen'))
    time += 100
    save('generated')
    time += 100
    writes.ended('s1', 't1', false)
    time += 10_000
    expect(by()).toEqual({ turn })
    save('mine', time)
    expect(by()).toBeUndefined()
  })

  it('may have removed a file that goes while it runs or just after, not one that goes later', () => {
    const gone = join(dir, 'gone.py')
    writes.began(bash('rm gone.py'))
    expect(by(gone)).toEqual({ turn })
    writes.ended('s1', 't1', true)
    time += 100
    expect(by(gone)).toEqual({ turn })
    time += 5000
    expect(by(gone)).toBeUndefined()
  })

  it('wrote nothing while it waited for the person, and counts from when they allowed it', () => {
    writes.began(bash('python gen'))
    writes.waits('s1', 't1')
    time += 100
    save('mine')
    expect(by()).toBeUndefined()
    time += 1000
    writes.allowed('s1', 't1')
    expect(by()).toBeUndefined()
    time += 100
    save('generated')
    expect(by()).toEqual({ turn })
  })

  it('claims nothing when the command surely writes nothing', () => {
    writes.began(bash('sleep 5'))
    save('mine')
    expect(by()).toBeUndefined()
  })

  // `cp -p`, `rsync -a`, `tar x`, `unzip`, `mv`: the file comes with the old mtime, and only its ctime says when.
  it.each([
    ['moved there', (old: string) => renameSync(old, doc)],
    ['copied with its times kept', (old: string) => execFileSync('cp', ['-p', old, doc])]
  ])('is taken to have written an old file %s while it runs, and still once it has ended', async (_how, put) => {
    const real = new ClaudeWrites()
    const old = join(dir, 'old.py')
    save('from before', Date.now() - 3_600_000, old)
    real.began(bash('python gen'))
    put(old)
    expect(real.by('p1', doc)).toEqual({ turn })
    real.ended('s1', 't1', true)
    expect(real.by('p1', doc)).toEqual({ turn })
  })

  it('did not write a file that nothing has touched since before it began', async () => {
    const real = new ClaudeWrites()
    save('mine', Date.now() - 3_600_000)
    await new Promise((r) => setTimeout(r, 50))
    real.began(bash('python gen'))
    expect(real.by('p1', doc)).toBeUndefined()
    real.ended('s1', 't1', true)
    expect(real.by('p1', doc)).toBeUndefined()
  })
})

describe('a request the CLI gives up (`control_cancel_request`)', () => {
  // It may have been decided elsewhere (a `PermissionRequest` hook of the person's), and the call then runs.
  it('still claims what the call writes if it runs after all, from the cancel on', () => {
    writes.began(edit())
    writes.waits('s1', 't1')
    writes.cancelled('s1', 't1')
    save('claude')
    writes.ended('s1', 't1', true)
    writes.over('s1')
    expect(by()).toEqual({ turn })
  })

  it('claims no save of a command made while the card waited', () => {
    writes.began(bash('python gen'))
    writes.waits('s1', 't1')
    save('mine, while the card waits')
    time += 100
    writes.cancelled('s1', 't1')
    expect(by()).toBeUndefined()
  })

  it('claims nothing for one that never ran by the end of the turn: no stamp is kept of it', () => {
    writes.began(edit())
    writes.waits('s1', 't1')
    save('mine, while the card waits')
    writes.cancelled('s1', 't1')
    writes.over('s1')
    expect(by()).toBeUndefined()
  })
})

describe('surelyWritesNothing', () => {
  it.each(['sleep 5', 'ls -la', 'cat main.txt', 'grep -n U1 main.txt | head -5', 'cd sub && ls', 'wc -l *.py; pwd', 'echo done'])('is sure of %s', (command) => {
    expect(surelyWritesNothing(command)).toBe(true)
  })

  it.each([
    'python gen', 'echo a > main.txt', 'cat a.py >> main.txt', "sed -i 's/a/b/' main.txt", 'cp a.py main.txt', 'rm main.txt', 'git checkout main.txt',
    'ls $(python gen)', 'echo `python gen`', 'cat <(python gen)', 'cat <<EOF\nx\nEOF', 'ls | xargs rm', 'ls && python gen', 'sleep 1 & python gen', 'ls\npython gen',
    'FOO=1 ls', '/tmp/ls', '', 42
  ])('is not sure of %s', (command) => {
    expect(surelyWritesNothing(command)).toBe(false)
  })
})
