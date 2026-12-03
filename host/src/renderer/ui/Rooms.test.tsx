import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { RoomsNav } from './Rooms'

const links = (html: string): Array<[string, boolean]> => [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map((m) => [m[2]!, m[1]!.includes('aria-current="page"')])

describe('the rooms, in the bar', () => {
  test.each([
    ['projects', 'Projects'],
    ['shelf', 'Shelf'],
    ['toolkits', 'Toolkits']
  ] as const)('on %s, that room alone is marked as the current one', (room, label) => {
    const html = renderToStaticMarkup(<RoomsNav room={room} onRoom={() => {}} />)
    expect(links(html)).toEqual(['Projects', 'Shelf', 'Toolkits'].map((one) => [one, one === label]))
    expect(html.match(/aria-current/g)).toHaveLength(1)
  })

  test('they are a navigation under its name', () => {
    expect(renderToStaticMarkup(<RoomsNav room="projects" onRoom={() => {}} />)).toMatch(/^<nav [^>]*aria-label="Rooms"/)
  })
})
