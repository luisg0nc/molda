import { afterEach, describe, expect, test, vi } from 'vitest'
import { referenceWarning } from '../../../shared/brief'
import { confirmReferences } from './confirmReferences'

const MB = 1024 * 1024
const file = (name: string, size: number): File => ({ name, size }) as File

/** What the window asked, with the person answering `yes`. */
function asking(yes: boolean) {
  const confirm = vi.fn((_words: string) => yes)
  vi.stubGlobal('window', { confirm })
  return confirm
}

afterEach(() => vi.unstubAllGlobals())

describe('the yes before a drop', () => {
  test('is not asked for up to 10 MiB a file, however many there are', () => {
    const confirm = asking(false)
    expect(confirmReferences([file('a.png', 10 * MB), file('b.pdf', 9 * MB), file('c.step', 2 * MB)])).toBe(true)
    expect(confirmReferences([])).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  test('is asked past it, in the words of the warning, and is the person’s answer', () => {
    const files = [file('plan.pdf', 24 * MB)]
    const yes = asking(true)
    expect(confirmReferences(files)).toBe(true)
    expect(yes).toHaveBeenCalledExactlyOnceWith(`${referenceWarning(files)}\n\nAdd it?`)
    asking(false)
    expect(confirmReferences(files)).toBe(false)
  })

  test('asks about them all when the drop has more than one', () => {
    const confirm = asking(true)
    confirmReferences([file('a.png', 10 * MB + 1), file('b.png', MB)])
    expect(confirm.mock.calls[0]![0]).toMatch(/\n\nAdd the 2 files\?$/)
  })
})
