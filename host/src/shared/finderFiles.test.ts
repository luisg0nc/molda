import { describe, expect, test } from 'vitest'
import { isFinderFile } from './finderFiles'

describe("Finder's own files", () => {
  test.each(['.DS_Store', '._a.txt', '._.DS_Store', '._'])('%s is one', (name) => {
    expect(isFinderFile(name)).toBe(true)
  })

  test.each(['a.txt', '.hidden', '.shelf.json', 'DS_Store', '.DS_Store.bak', '.ds_store', 'a._b', '_.a'])('%s is none', (name) => {
    expect(isFinderFile(name)).toBe(false)
  })
})
