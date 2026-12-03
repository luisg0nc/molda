import { describe, expect, it } from 'vitest'
import { capital, numberedPieces } from './numbered'

const set = (text: string): string[] => numberedPieces(text).filter((_, n) => n % 2 === 1)

describe('what a sentence has set in the face of numbers', () => {
  it('takes numbers with their sign and their separators, and no letter of a word', () => {
    expect(set('1,607,144 items, 2518 × 2351 mm, rms 0.003 mm, at -95.6')).toEqual(['1,607,144', '2518', '2351', '0.003', '-95.6'])
    expect(set('Words alone have none')).toEqual([])
  })

  it('takes a name made of letters and digits whole: half of it in another face reads as two', () => {
    expect(numberedPieces('move U2 and h12 past SW1')).toEqual(['move ', 'U2', ' and ', 'h12', ' past ', 'SW1', ''])
  })

  it("sets a release's version whole", () => {
    expect(numberedPieces('Next: v1.2.0 into out/v1.2.0/')).toEqual(['Next: ', 'v1.2.0', ' into out/', 'v1.2.0', '/'])
  })

  it('starts a sentence with a capital', () => {
    expect(capital('plane RMS 0.8 mm')).toBe('Plane RMS 0.8 mm')
  })
})
