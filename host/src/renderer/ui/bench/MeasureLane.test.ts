import { describe, expect, test } from 'vitest'
import { checkedNote, NOTHING_CHECKS } from './MeasureLane'

describe('what the Measure lane says checks the chosen size', () => {
  const hole = JSON.stringify({ measure: 'diameter', a: { ref: 'bracket/base/@bore' }, value: 8, exact: true })
  const between = JSON.stringify({ measure: 'distance', a: { ref: 'bracket/base/F3' }, b: { ref: 'plate/plate/F1' }, value: 10, exact: true })

  test('is the answer about this very size', () => {
    expect(checkedNote({ asked: hole, name: 'Dimension' }, hole)).toBe('Checked by Dimension')
    expect(checkedNote({ asked: between, name: null }, between)).toBe(NOTHING_CHECKS)
  })

  test("is nothing while it is asked: never another size's answer, nor this one's before its toolkit made it exact", () => {
    // Chosen after a size between two items, which nothing checks: not said of the hole.
    expect(checkedNote({ asked: between, name: null }, hole)).toBeNull()
    expect(checkedNote({ asked: hole, name: 'Dimension' }, between)).toBeNull()
    const roughly = JSON.stringify({ measure: 'diameter', a: { ref: 'bracket/base/@bore' }, value: 7.98, exact: false })
    expect(checkedNote({ asked: roughly, name: null }, hole)).toBeNull()
    expect(checkedNote(null, hole)).toBeNull()
    expect(checkedNote({ asked: hole, name: 'Dimension' }, null)).toBeNull()
  })
})
