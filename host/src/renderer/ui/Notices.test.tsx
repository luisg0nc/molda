import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import { Notices } from './Notices'

const draw = (notices: Array<{ id: string; text: string }>): string => renderToStaticMarkup(<Notices notices={notices} onDismiss={() => {}} />)

test('each notice is a banner with its words and its own Dismiss', () => {
  const html = draw([{ id: 'a', text: 'The first thing.' }, { id: 'b', text: 'The second thing.' }])
  expect(html.match(/class="notice"/g)).toHaveLength(2)
  expect(plainText(html)).toContain('The first thing.')
  expect(plainText(html)).toContain('The second thing.')
  expect(html.match(/>Dismiss<\/button>/g)).toHaveLength(2)
})

test('a notice with something to run keeps it folded under its label, each command in a block of its own', () => {
  const how = { label: 'How to do it', intro: 'Two ways.', steps: [{ words: 'The first.', commands: 'one\ntwo' }, { words: 'None here.', commands: '' }] }
  const html = renderToStaticMarkup(<Notices notices={[{ id: 'a', text: 'Something is off', how }]} onDismiss={() => {}} />)
  expect(html).toContain('<details class="notice-how"><summary>How to do it</summary>')
  expect(plainText(html)).toContain('Two ways.')
  expect(plainText(html)).toContain('The first.')
  expect(html).toContain('<pre class="notice-commands">one\ntwo</pre>')
  expect(html.match(/<pre/g)).toHaveLength(1)
  expect(draw([{ id: 'b', text: 'Plain.' }])).not.toContain('<details')
})

test('with nothing to say, what announces them is there all the same, and empty', () => {
  expect(draw([])).toBe('<div class="notices" role="status" data-region="notices"></div>')
})
