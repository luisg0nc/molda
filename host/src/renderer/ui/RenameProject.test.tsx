import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { drive, find, named } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { RenameForm, RenameProject, type RenameFormProps } from './RenameProject'

const props = (over: Partial<RenameFormProps> = {}): RenameFormProps => ({ name: 'lamp', rename: async () => ({ ok: true }), onDone: () => {}, ...over })
const field = (tree: any) => find(tree, (one) => one.type === 'input')
const send = (tree: any) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: () => {} })

describe('"Rename"', () => {
  test('is a button that opens a card, closed at first, that names its project for a screen reader', () => {
    const html = renderToStaticMarkup(<RenameProject name="Desk lamp" rename={async () => ({ ok: true })} />)
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*aria-label="Rename Desk lamp"[^>]*>Rename<\/button>/)
    expect(html).not.toContain('<form')
  })

  test('its form has the name as it is, no longer than 64, and says that the folder keeps its own', () => {
    const html = renderToStaticMarkup(<RenameForm {...props()} />)
    expect(html).toMatch(/<input[^>]*maxLength="64"[^>]*value="lamp"/)
    expect(plainText(html)).toContain('The folder keeps its name.')
  })

  test('sends the new name, trimmed, and is done when it is taken', async () => {
    const rename = vi.fn(async () => ({ ok: true as const }))
    const onDone = vi.fn()
    drive(RenameForm, props({ rename, onDone }), [(tree) => field(tree).props.onChange({ target: { value: ' Desk lamp ' } }), send])
    expect(rename).toHaveBeenCalledWith('Desk lamp')
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  test('says why a name cannot be taken and sends none', () => {
    const rename = vi.fn(async () => ({ ok: true as const }))
    const html = drive(RenameForm, props({ rename }), [(tree) => field(tree).props.onChange({ target: { value: '  ' } }), send])
    expect(plainText(html)).toContain('Give the project a name.')
    expect(rename).not.toHaveBeenCalled()
  })

  test('gives up with no change by Cancel, and for the name it has already', () => {
    const rename = vi.fn(async () => ({ ok: true as const }))
    const onDone = vi.fn()
    drive(RenameForm, props({ rename, onDone }), [send])
    drive(RenameForm, props({ rename, onDone }), [(tree) => named(tree, 'Cancel').props.onClick()])
    expect(onDone).toHaveBeenCalledTimes(2)
    expect(rename).not.toHaveBeenCalled()
  })
})
