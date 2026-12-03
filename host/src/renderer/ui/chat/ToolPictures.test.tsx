import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { ChatImage } from '../../../shared/chat'
import { ChatPlace } from './place'
import { pictureName, ToolPictures } from './ToolPictures'

const HASH = 'a'.repeat(64)
const kept: ChatImage = { id: 'p1', hash: HASH, bytes: 90, mediaType: 'image/jpeg', width: 640, height: 480 }
const draw = (images: ChatImage[], name = 'mcp__molda__look'): string =>
  renderToStaticMarkup(
    <ChatPlace.Provider value={{ project: 'p0123456789ab' }}>
      <ToolPictures name={name} images={images} />
    </ChatPlace.Provider>
  )

describe('a picture’s name', () => {
  test.each([
    ['mcp__molda__look', 'look picture, 640 by 480'],
    ['mcp__other__snap', 'other · snap picture, 640 by 480'],
    ['Read', 'Read picture, 640 by 480']
  ])('says the tool and the size: %s', (tool, name) => {
    expect(pictureName(tool, 640, 480)).toBe(name)
  })

  test('says no size that is not known', () => expect(pictureName('Read')).toBe('Read picture'))
})

describe('the pictures of a tool’s card', () => {
  test('a kept one is a button holding its picture, read through the project’s protocol by its hash', () => {
    const html = draw([kept])
    expect(html).toContain(`<img src="molda-project://p0123456789ab/chat/pictures/${HASH}.jpg" alt="look picture, 640 by 480" width="640" height="480"/>`)
    expect(html).toMatch(/<button type="button" class="chat-picture"[^>]*><img /)
    expect(html).not.toContain('<a ')
  })

  test.each<[string, ChatImage]>([
    ['one with no hash', { id: 'p1', mediaType: 'image/png' }],
    ['one a log names by what is no hash', { id: 'p1', mediaType: 'image/png', hash: '../../molda.json' }],
    ['one of a type that is not kept', { id: 'p1', mediaType: 'image/gif', hash: HASH }]
  ])('%s is said, and nothing is asked for', (_what, image) => {
    const html = draw([image])
    expect(html).toContain('A picture, not kept here')
    expect(html).not.toContain('<img')
  })

  test('one whose file is being written shows nothing yet', () => {
    expect(draw([{ id: 'p1', mediaType: 'image/png', keeping: true }])).toBe('')
  })

  test('none is nothing', () => expect(draw([])).toBe(''))
})
