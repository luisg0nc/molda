import type { BuildCause } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { causeWords, type Why } from './buildCause'

const turn = { prompt: 'a1b2c3-u7' }
const words = (why: Why): string | null => causeWords(why, 'Kit')

describe("a build's cause in words", () => {
  test.each<[BuildCause, Omit<Why, 'cause'>, string]>([
    [{ by: 'person' }, {}, 'you'],
    [{ by: 'person', turn }, { prompt: 12 }, 'you'],
    [{ by: 'person', note: 'corner_r set to 4' }, {}, 'you · corner_r set to 4'],
    [{ by: 'agent', turn }, { prompt: 12, promptSaid: 'Round the corners' }, 'Claude, prompt 12: Round the corners'],
    [{ by: 'agent', turn, note: 'corner_r set to 4' }, { prompt: 12, promptSaid: 'Round them' }, 'Claude, prompt 12: Round them · corner_r set to 4'],
    // The chat's log has the prompt and none of its words, as of one that was a picture alone.
    [{ by: 'agent', turn }, { prompt: 12 }, 'Claude, prompt 12'],
    // The chat's log is not there, or has no such prompt.
    [{ by: 'agent', turn }, {}, 'Claude'],
    [{ by: 'toolkit', note: 'new files' }, {}, 'Kit: new files'],
    [{ by: 'toolkit' }, {}, 'Kit'],
    [{ by: 'outside' }, {}, 'a file changed outside'],
    // The words of the prompt are of what Claude was asked, not of who saved the file.
    [{ by: 'outside', turn }, { prompt: 12, promptSaid: 'Round them' }, 'a file changed while Claude worked (prompt 12)'],
    [{ by: 'outside', turn }, {}, 'a file changed while Claude worked'],
    [{ by: 'reads' }, { readsChanged: ['box'] }, 'because box changed'],
    [{ by: 'reads' }, { readsChanged: ['box', 'lid', 'ctl'] }, 'because box, lid and ctl changed'],
    // A record the host made for a fault of what the item reads says of no build that it read.
    [{ by: 'reads' }, {}, 'because what it reads changed'],
    [{ by: 'open' }, {}, 'when the project opened']
  ])('%j, %j: %s', (cause, rest, said) => {
    expect(words({ cause, ...rest })).toBe(said)
  })

  test('the first build after Go back says where the person went back to, whatever else its record says', () => {
    expect(words({ cause: { by: 'person' }, backTo: 12 })).toBe('went back to #12')
    // A line of a record written before causes were kept.
    expect(words({ backTo: 12 })).toBe('went back to #12')
  })

  test('says nothing of a `by` it does not know, nor with no cause', () => {
    expect(words({ cause: { by: 'later' as BuildCause['by'], note: 'x' } })).toBeNull()
    expect(words({})).toBeNull()
  })
})
