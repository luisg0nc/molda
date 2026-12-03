import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { JobState } from '../../shared/jobs'
import { plainText } from '../../test/plainText'
import { StatusJobs } from './JobLine'

const job: JobState = { item: 'box', label: 'Counting', startedAt: '2026-03-01T10:00:00.000Z', line: 'Counted 3 of 9.', cancelling: false }

/** The first element of a type in what a component answered. */
function find(node: ReactNode, type: string): ReactElement<{ onClick(): void }> | undefined {
  if (Array.isArray(node)) return node.map((one) => find(one as ReactNode, type)).find(Boolean)
  const element = node as ReactElement<{ children?: ReactNode; onClick(): void }> | null | undefined
  if (!element?.props) return undefined
  return element.type === type ? element : find(element.props.children, type)
}

describe('the jobs in the status line', () => {
  test('each reads its label, its item and its last line, with Cancel', () => {
    const html = renderToStaticMarkup(<StatusJobs jobs={[job, { ...job, item: 'lid', label: 'Sorting', line: null }]} onCancel={() => {}} />)
    expect(plainText(html)).toContain('Counting for box')
    expect(plainText(html)).toContain('Counted 3 of 9.')
    expect(plainText(html)).toContain('Sorting for lid')
    expect(html).toMatch(/<button[^>]*aria-label="Cancel Counting for box"[^>]*>Cancel<\/button>/)
    expect(html).toMatch(/<button[^>]*aria-label="Cancel Sorting for lid"[^>]*>Cancel<\/button>/)
  })

  test('one that is being cancelled says so, and its button takes no more presses', () => {
    const html = renderToStaticMarkup(<StatusJobs jobs={[{ ...job, cancelling: true }]} onCancel={() => {}} />)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Cancelling…<\/button>/)
  })

  test('with none there is nothing but its place', () => {
    const html = renderToStaticMarkup(<StatusJobs jobs={[]} onCancel={() => {}} />)
    expect(html).toBe('<span class="status-jobs"></span>')
  })

  test('Cancel is for the item of its job', () => {
    const cancelled: string[] = []
    const wrapper = StatusJobs({ jobs: [job], onCancel: (item) => void cancelled.push(item) })
    find(wrapper, 'button')!.props.onClick()
    expect(cancelled).toEqual(['box'])
  })
})
