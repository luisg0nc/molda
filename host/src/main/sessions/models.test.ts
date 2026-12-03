import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MODEL_ALIASES } from '../../shared/chat'
import { KnownModels, modelsOf, startChoice } from './models'

const dirs: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'molda models-')))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('modelsOf', () => {
  it('keeps what can be chosen and passed, with the efforts the CLI says each takes', () => {
    expect(
      modelsOf([
        { value: 'default', displayName: 'Default (recommended)', supportsEffort: true, supportedEffortLevels: ['max', 'low', 'high', 'bogus'] },
        { value: 'haiku', displayName: 'Haiku', supportsEffort: false },
        { value: 'sonnet' },
        { value: '--bare', displayName: 'Not one' },
        { value: 'haiku', displayName: 'Again' },
        'opus',
        null
      ])
    ).toEqual([
      { value: 'default', displayName: 'Default (recommended)', efforts: ['low', 'high', 'max'] },
      { value: 'haiku', displayName: 'Haiku', efforts: [] },
      { value: 'sonnet', displayName: 'sonnet' }
    ])
  })

  it('is none of what is not a list', () => {
    expect(modelsOf(undefined)).toEqual([])
    expect(modelsOf({ value: 'opus' })).toEqual([])
  })
})

describe('the models known before a session', () => {
  it('are Claude Code\'s aliases until a CLI has said its own, then those, kept in the file', async () => {
    const file = join(temp(), 'models.json')
    const known = new KnownModels(file)
    expect(await known.list()).toEqual(MODEL_ALIASES)
    await known.heard([{ value: 'opus', displayName: 'Opus 5.5', efforts: ['low', 'max'] }])
    expect(await known.list()).toEqual([{ value: 'opus', displayName: 'Opus 5.5', efforts: ['low', 'max'] }])
    expect(await new KnownModels(file).list()).toEqual([{ value: 'opus', displayName: 'Opus 5.5', efforts: ['low', 'max'] }])
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ models: [{ value: 'opus', displayName: 'Opus 5.5', efforts: ['low', 'max'] }] })
  })

  it('keep the last list for an empty one, and the aliases for a file that is not theirs', async () => {
    const file = join(temp(), 'models.json')
    writeFileSync(file, 'not json')
    const known = new KnownModels(file)
    expect(await known.list()).toEqual(MODEL_ALIASES)
    await known.heard([{ value: 'sonnet', displayName: 'Sonnet' }])
    await known.heard([])
    expect(await known.list()).toEqual([{ value: 'sonnet', displayName: 'Sonnet' }])
  })

  it('are of this run alone with no file', async () => {
    const known = new KnownModels(null)
    await known.heard([{ value: 'sonnet', displayName: 'Sonnet' }])
    expect(await known.list()).toEqual([{ value: 'sonnet', displayName: 'Sonnet' }])
    expect(await new KnownModels(null).list()).toEqual(MODEL_ALIASES)
  })
})

describe('startChoice', () => {
  const list = [
    { value: 'opus', displayName: 'Opus', efforts: ['low', 'high'] as Array<'low' | 'high'> },
    { value: 'haiku', displayName: 'Haiku', efforts: [] }
  ]
  it('passes nothing when nothing was chosen', () => {
    expect(startChoice({}, list)).toEqual({ choice: {} })
  })
  it('passes a model and effort the list still has', () => {
    expect(startChoice({ model: 'opus', effort: 'high' }, list)).toEqual({ choice: { model: 'opus', effort: 'high' } })
  })
  it('passes over a model the list no longer has, quietly and with its effort', () => {
    const { choice, note } = startChoice({ model: 'gone', effort: 'low' }, list)
    expect(choice).toEqual({ effort: 'low' })
    expect(note).toContain('gone')
  })
  it('passes over an effort the model does not take', () => {
    const { choice, note } = startChoice({ model: 'haiku', effort: 'high' }, list)
    expect(choice).toEqual({ model: 'haiku' })
    expect(note).toContain('High')
  })
})
