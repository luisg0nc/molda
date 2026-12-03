import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { deniedAnswer, refusalOf } from './reach'

describe('refusalOf', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-reach-')))
  const dir = join(root, 'a')
  mkdirSync(join(dir, 'sub'), { recursive: true })
  mkdirSync(join(root, 'b'))
  mkdirSync(join(root, 'common'))
  symlinkSync(join(root, 'b'), join(dir, 'link'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it("lets the project's own files through, for every tool that writes", () => {
    for (const name of ['Write', 'Edit', 'MultiEdit']) {
      expect(refusalOf(dir, name, { file_path: join(dir, 'main.txt') })).toBeUndefined()
      expect(refusalOf(dir, name, { file_path: join(dir, 'sub', 'new.py') })).toBeUndefined()
    }
    expect(refusalOf(dir, 'NotebookEdit', { notebook_path: join(dir, 'n.ipynb') })).toBeUndefined()
  })
  it('refuses a write through a dangling link that lands under .molda/ or outside the project', () => {
    const bare = join(root, 'dangling')
    mkdirSync(join(bare, 'sub'), { recursive: true })
    // Under .molda/, which is not there yet either, straight and by a chain.
    symlinkSync('.molda/session.json', join(bare, 'notes.json'))
    symlinkSync('../notes.json', join(bare, 'sub', 'chain.json'))
    for (const path of ['notes.json', 'sub/chain.json']) expect([path, refusalOf(bare, 'Write', { file_path: path })]).toEqual([path, expect.stringContaining('Write may not write under .molda/')])
    // Beside the project, by a relative link, a whole one, and a chain that comes back in on the way.
    symlinkSync('../b/new.py', join(bare, 'beside.py'))
    symlinkSync(join(root, 'fresh', 'new.py'), join(bare, 'sub', 'away.py'))
    symlinkSync('sub/away.py', join(bare, 'round.py'))
    for (const path of ['beside.py', 'sub/away.py', 'round.py']) expect([path, refusalOf(bare, 'Edit', { file_path: path })]).toEqual([path, expect.stringContaining(`works on the project in ${bare}`)])
    // One that stays in the project is the project's own, also when it is reached from outside it.
    symlinkSync('sub/later.py', join(bare, 'later.py'))
    symlinkSync(join(bare, 'sub', 'later.py'), join(root, 'b', 'into.py'))
    expect(refusalOf(bare, 'Write', { file_path: 'later.py' })).toBeUndefined()
    expect(refusalOf(bare, 'Write', { file_path: join(root, 'b', 'into.py') })).toBeUndefined()
  })
  it('refuses anything outside the project folder, a folder beside it among them, and says why', () => {
    for (const file of [join(root, 'b', 'main.txt'), join(root, 'top.py'), join(root, 'common', 'shared.py'), join(root, 'fresh', 'main.txt'), join(dir, '..', 'b', 'x.py'), join(dir, 'link', 'x.py')]) {
      expect(refusalOf(dir, 'Write', { file_path: file })).toContain(`works on the project in ${dir}`)
    }
    expect(refusalOf(dir, 'NotebookEdit', { notebook_path: join(root, 'b', 'n.ipynb') })).toContain('NotebookEdit')
  })
  it('refuses a write under .molda/ of the project, and lets a Read be', () => {
    expect(refusalOf(dir, 'Write', { file_path: join(dir, '.molda', 'session.json') })).toContain('Write may not write under .molda/')
    expect(refusalOf(dir, 'Edit', { file_path: '.molda/chat/x.jsonl' })).toContain('Edit may not write under .molda/')
    expect(refusalOf(dir, 'Read', { file_path: join(dir, '.molda', 'session.json') })).toBeUndefined()
    expect(refusalOf(dir, 'Write', { file_path: join(dir, 'molda', 'x.py') })).toBeUndefined()
  })
  it('ends its looking at a link that goes round in a circle', () => {
    symlinkSync('loop-b.md', join(dir, 'loop-a.md'))
    symlinkSync('loop-a.md', join(dir, 'loop-b.md'))
    expect(refusalOf(dir, 'Write', { file_path: 'loop-a.md' })).toBeUndefined()
  })
  it('leaves other tools and inputs it cannot read to the CLI', () => {
    expect(refusalOf(dir, 'Bash', { command: 'echo > ../b/x' })).toBeUndefined()
    expect(refusalOf(dir, 'Read', { file_path: join(root, 'b', 'main.txt') })).toBeUndefined()
    expect(refusalOf(dir, 'Write', {})).toBeUndefined()
    expect(refusalOf(dir, 'Write', null)).toBeUndefined()
  })
  it('answers as the CLI reads a refusal', () => {
    expect(deniedAnswer('no')).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' } })
  })
})
