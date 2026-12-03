import { describe, expect, it } from 'vitest'
import { ReadinessBook } from '../toolkits/readiness'
import { forgetWhenReadinessChanges } from './again'

const book = (): { readiness: ReadinessBook; forgot: string[]; says: { ok: boolean; found?: string } } => {
  const readiness = new ReadinessBook()
  const forgot: string[] = []
  const says: { ok: boolean; found?: string } = { ok: false }
  readiness.set('alpha', async () => [{ id: 'environment', label: 'Environment', ...says }])
  forgetWhenReadinessChanges(readiness, () => ['alpha'], { forget: (id) => void forgot.push(id) })
  return { readiness, forgot, says }
}

describe('what previews forget as readiness changes', () => {
  it('forgets for a toolkit when its checks find something else, and not for the same findings', async () => {
    const { readiness, forgot, says } = book()
    await readiness.run('alpha')
    expect(forgot).toEqual(['alpha'])
    // The same again, and a run under way, change nothing.
    await readiness.run('alpha')
    expect(forgot).toEqual(['alpha'])
    says.ok = true
    await readiness.run('alpha')
    expect(forgot).toEqual(['alpha', 'alpha'])
    says.found = 'made again'
    await readiness.run('alpha')
    expect(forgot).toHaveLength(3)
  })
})
