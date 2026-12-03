import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { drive } from '../../../test/drive'
import { DropZone, type DropZoneProps } from './DropZone'

const file = (name: string, size = 10): File => ({ name, size, lastModified: 1 }) as File
const MiB = 1024 * 1024

let confirm: ReturnType<typeof vi.fn>
const stub = (yes: boolean): void => void vi.stubGlobal('window', { confirm: (confirm = vi.fn(() => yes)) })
afterEach(() => vi.unstubAllGlobals())

/** The zone's elements, as one draw of it gives them: it has no state of its own but what is dragged over it. */
function zone(over: Partial<DropZoneProps> = {}) {
  const onFiles = vi.fn()
  let tree: Parameters<typeof find>[0]
  drive(DropZone, { files: [], onFiles, ...over }, [(drawn) => (tree = drawn)])
  const drop = (files: File[]): void => {
    const target = find(tree, (one) => typeof one.props.onDrop === 'function')
    target.props.onDrop({ preventDefault: () => {}, dataTransfer: { files } })
  }
  const choose = (files: File[]): void => {
    const input = find(tree, (one) => one.props.type === 'file')
    input.props.onChange({ target: { files, value: 'x' } })
  }
  return { onFiles, drop, choose, tree: () => tree }
}

describe('the drop zone of a new project', () => {
  test('says what it takes, with a way to choose them', () => {
    const html = renderToStaticMarkup(<DropZone files={[]} onFiles={() => {}} />)
    for (const words of ['Drop photos, PDFs or STEP files', "They go into the project's brief as references.", 'Choose files']) expect(plainText(html).replace(/&#x27;/g, "'")).toContain(words)
    expect(html).toMatch(/<input[^>]*type="file"[^>]*multiple/)
    expect(html).not.toContain('<ul')
  })

  test('adds what is dropped and what is chosen after what is there, one of each file once', () => {
    stub(true)
    const there = file('a.png')
    const { onFiles, drop, choose } = zone({ files: [there] })
    drop([file('b.pdf'), file('a.png')])
    expect(onFiles).toHaveBeenLastCalledWith([there, file('b.pdf')])
    choose([file('c.step')])
    expect(onFiles).toHaveBeenLastCalledWith([there, file('c.step')])
    expect(confirm).not.toHaveBeenCalled()
  })

  test('asks about a file of 24 MiB as it is added, and adds it only after a yes', () => {
    stub(false)
    const no = zone()
    no.drop([file('part.step', 24 * MiB)])
    expect(confirm).toHaveBeenCalledOnce()
    expect(String(confirm.mock.calls[0]![0])).toContain('part.step is 24 MB.')
    expect(no.onFiles).not.toHaveBeenCalled()
    stub(true)
    const yes = zone()
    yes.choose([file('part.step', 24 * MiB)])
    expect(yes.onFiles).toHaveBeenCalledWith([file('part.step', 24 * MiB)])
  })

  test('lists the files, each with a way to take it out', () => {
    const files = [file('a.png'), file('b.pdf')]
    const { onFiles, tree } = zone({ files })
    const html = renderToStaticMarkup(<DropZone files={files} onFiles={() => {}} />)
    expect(html.match(/<li/g)).toHaveLength(2)
    expect(plainText(html)).toContain('b.pdf')
    elements(tree()).find((one) => one.props['aria-label'] === 'Take a.png out')!.props.onClick()
    expect(onFiles).toHaveBeenCalledWith([files[1]])
  })
})
