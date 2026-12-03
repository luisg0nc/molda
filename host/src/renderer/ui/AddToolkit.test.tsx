import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { ToolkitQuestion } from '../../shared/toolkits'
import { drive, find, named } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { AddChoices, type AddChoicesProps, AddToolkit, type AddToolkitProps, AskedAbout, DownloadLine } from './AddToolkit'

const nothing = (): void => {}
const choices = (over: Partial<AddChoicesProps> = {}): AddChoicesProps => ({ onAdd: nothing, onClose: nothing, ...over })

const type = (value: string) => (tree: Parameters<typeof find>[0]) =>
  find(tree, (one) => one.props['aria-label'] === "The https address of a toolkit's archive").props.onChange({ currentTarget: { value } })
const press = (name: string) => (tree: Parameters<typeof find>[0]) => named(tree, name).props.onClick()
const submit = (tree: Parameters<typeof find>[0]): void => find(tree, (one) => typeof one.props.onSubmit === 'function').props.onSubmit({ preventDefault: nothing })

describe('what the add button offers', () => {
  test('a folder, a file and an address', () => {
    const read = plainText(drive(AddChoices, choices(), []))
    for (const line of ['From a folder', 'From a file', 'From an address']) expect(read).toContain(line)
  })

  test.each([
    ['From a folder', 'folder'],
    ['From a file', 'file']
  ])('%s asks for it at once and puts the card away', (button, how) => {
    const onAdd = vi.fn()
    const onClose = vi.fn()
    drive(AddChoices, choices({ onAdd, onClose }), [press(button)])
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(how)
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('From an address asks for the address, and adds it without the blanks around it', () => {
    const onAdd = vi.fn()
    const html = drive(AddChoices, choices({ onAdd }), [press('From an address'), type('  https://example.test/kit.tgz '), submit])
    expect(html).toContain('type="url"')
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ url: 'https://example.test/kit.tgz' })
  })

  test('an empty address asks for nothing', () => {
    const onAdd = vi.fn()
    drive(AddChoices, choices({ onAdd }), [press('From an address'), type('  '), submit])
    expect(onAdd).not.toHaveBeenCalled()
  })
})

const question = (over: Partial<ToolkitQuestion> = {}): ToolkitQuestion => ({ ask: 1, id: 'kit', name: 'Kit', version: '1.1.0', from: '/tmp/kit', bytes: 12, ...over })
const SHA = 'ab'.repeat(32)
const asked = (over: Partial<ToolkitQuestion> = {}): string => plainText(renderToStaticMarkup(<AskedAbout asked={question(over)} />).replace(/<\/span>/g, '\n'))

describe('what the question before one is added says', () => {
  test('the trust words and where it came from', () => {
    const read = asked()
    expect(read).toContain('A toolkit runs code on this computer, as an editor extension does. Add one only if you trust who made it.')
    expect(read).toContain('From /tmp/kit')
    expect(read).not.toContain('SHA-256')
    expect(read).not.toContain('replaces')
  })

  test('the SHA-256 of an archive, whole', () => {
    expect(asked({ from: 'https://example.test/kit.tgz', sha256: SHA })).toContain(`SHA-256 ${SHA}`)
  })

  test('what it replaces, and, where that is the one running, what it stops', () => {
    expect(asked({ replaces: '1.0.0', stops: { version: '1.0.0', builtIn: false, replaced: true } })).toContain('This replaces 1.0.0. Its builds and jobs that run now are stopped.')
  })

  test('of one replaced that is not running, nothing is said to be stopped', () => {
    const read = asked({ replaces: '1.0.0' })
    expect(read).toContain('This replaces 1.0.0.')
    expect(read).not.toContain('stopped')
  })

  test.each([
    [true, 'This takes the place of 1.2.0, which came with MOLDA and runs now. Its builds and jobs that run now are stopped.'],
    [false, 'This takes the place of the added 1.2.0, which runs now. Its builds and jobs that run now are stopped.']
  ])('a running one it goes ahead of, which it does not replace (built in: %s)', (builtIn, words) => {
    const read = asked({ stops: { version: '1.2.0', builtIn, replaced: false } })
    expect(read).toContain(words)
    expect(read).not.toContain('replaces')
  })

  test.each([
    [true, 'It will be kept, but it will not be the one that runs: MOLDA picks 1.2.0, which came with it.'],
    [false, 'It will be kept, but it will not be the one that runs: MOLDA picks the added 1.2.0.']
  ])('of one that will not run, which does in its place (built in: %s)', (builtIn, words) => {
    const read = asked({ behind: { version: '1.2.0', builtIn } })
    expect(read).toContain(words)
    expect(read).not.toContain('stopped')
  })
})

describe('a download in the room', () => {
  const room = (over: Partial<AddToolkitProps> = {}): AddToolkitProps => ({ adding: false, downloading: null, problem: null, asked: null, onAdd: nothing, onAnswer: nothing, onCancelDownload: nothing, ...over })
  const coming = { download: 1, from: 'https://example.test/kit.tgz', bytes: 0 }
  const read = (over: Partial<AddToolkitProps>): string => plainText(renderToStaticMarkup(<AddToolkit {...room(over)} />))

  test.each([
    [{ bytes: 0 }, 'Downloading: 0 KB'],
    [{ bytes: 340 * 1024 }, 'Downloading: 340 KB'],
    [{ bytes: 1_572_864, total: 12 * 1024 * 1024 }, 'Downloading: 1.5 MB of 12.0 MB'],
    [{ bytes: 10 * 1024, total: 800 * 1024 }, 'Downloading: 10 KB of 800 KB']
  ])('says how much has come, of the whole where it is known: %j', (so, words) => {
    expect(read({ adding: true, downloading: { ...coming, ...so } })).toContain(words)
  })

  test('has a bar where the whole is known, and a Cancel', () => {
    const html = renderToStaticMarkup(<AddToolkit {...room({ adding: true, downloading: { ...coming, bytes: 5, total: 10 } })} />)
    expect(html).toMatch(/<progress[^>]*max="10"[^>]*value="5"/)
    expect(html).toContain('>Cancel</button>')
    expect(renderToStaticMarkup(<AddToolkit {...room({ adding: true, downloading: coming })} />)).not.toContain('<progress')
  })

  test('its Cancel cancels it, and with none there is neither', () => {
    const onCancelDownload = vi.fn()
    drive(DownloadLine, { downloading: coming, onCancel: onCancelDownload }, [press('Cancel')])
    expect(onCancelDownload).toHaveBeenCalledOnce()
    expect(read({})).not.toContain('Downloading')
    expect(read({})).not.toContain('Cancel')
  })
})
