import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { spelled } from './exactName'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-exact-')))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('says whether a folder holds a name as written, and how else it is spelled there', async () => {
  mkdirSync(join(root, 'Todo'))
  writeFileSync(join(root, 'ideas'), '')
  expect(await spelled(root, 'todo')).toEqual({ exact: false, other: 'Todo' })
  expect(await spelled(root, 'Todo')).toEqual({ exact: true, other: null })
  expect(await spelled(root, 'ideas')).toEqual({ exact: true, other: null })
  expect(await spelled(root, 'none')).toEqual({ exact: false, other: null })
})

test('a folder that is not there, or is a file, holds nothing', async () => {
  writeFileSync(join(root, 'file'), '')
  expect(await spelled(join(root, 'gone'), 'todo')).toEqual({ exact: false, other: null })
  expect(await spelled(join(root, 'file'), 'todo')).toEqual({ exact: false, other: null })
})
