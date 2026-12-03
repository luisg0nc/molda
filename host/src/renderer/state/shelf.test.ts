import { expect, test, vi } from 'vitest'
import type { ShelfListing } from '../../shared/shelf'
import { shelfReader } from './shelf'

const listing: ShelfListing = { dir: '/shelf', entries: [] }
const flush = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

test('why the shelf could not be read goes once a later read works', async () => {
  const answers: Array<() => Promise<ShelfListing>> = [async () => Promise.reject(new Error('The shelf cannot be read.')), async () => listing]
  const told = vi.fn()
  const reader = shelfReader(() => answers.shift()!(), told)
  reader.read()
  await flush()
  expect(told).toHaveBeenLastCalledWith({ unread: 'The shelf cannot be read.' })
  reader.read()
  await flush()
  expect(told).toHaveBeenLastCalledWith({ listing, unread: null })
})

test('only the newest read is told, and none once it is stopped', async () => {
  let fail!: (e: unknown) => void
  const answers: Array<() => Promise<ShelfListing>> = [() => new Promise((_, reject) => (fail = reject)), async () => listing, async () => listing]
  const told = vi.fn()
  const reader = shelfReader(() => answers.shift()!(), told)
  reader.read()
  reader.read()
  await flush()
  fail(new Error('late'))
  await flush()
  expect(told.mock.calls).toEqual([[{ listing, unread: null }]])
  reader.read()
  reader.stop()
  await flush()
  expect(told).toHaveBeenCalledTimes(1)
})
