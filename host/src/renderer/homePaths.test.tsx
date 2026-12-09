// No room or page shows a path under the person's home whole: each place that shows one, drawn with such a path.

import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ToolkitState } from '../shared/toolkits'
import { toolLabel } from '../shared/chat'
import { drive, find } from '../test/drive'
import { plainText } from '../test/plainText'
import { actions, store } from './state/store'
import { homes, setHomes } from './state/home'
import { AskedAbout } from './ui/AddToolkit'
import { Notices } from './ui/Notices'
import { ProjectMenu } from './ui/projects/ProjectMenu'
import { ProjectTag } from './ui/projects/ProjectTag'
import { NewName } from './ui/projects/StartProject'
import { reason } from './ui/reason'
import { NO_FILTER } from './ui/shelf/rules'
import { ShelfList } from './ui/ShelfRoom'
import { ToolkitsRoom } from './ui/ToolkitsRoom'

const HOME = '/home/ana'
beforeAll(() => setHomes([HOME]))
// `Confirm` looks at what has the focus as it is asked, and there is no document here.
beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', { activeElement: null, body: null })
})
afterEach(() => vi.unstubAllGlobals())
afterAll(() => {
  setHomes([])
  actions.reset()
})

/** What is read of a drawing, with what its tooltips say. */
function says(html: string): string {
  const titles = [...html.matchAll(/title="([^"]*)"/g)].map((m) => m[1])
  return plainText([html, ...titles].join(' '))
}
const clean = (html: string, shown: string): void => {
  expect(says(html)).toContain(shown)
  expect(says(html)).not.toContain(HOME)
}

describe('a path under the home', () => {
  test('in the Shelf room: where the shelf is, an entry’s problem and where it is used', () => {
    const html = renderToStaticMarkup(
      <ShelfList
        listing={{
          dir: `${HOME}/shelf`,
          entries: [{ id: 'hello', name: 'Hello', toolkit: 'example', toolkitName: 'Example', kind: 'snippet', kindName: 'Snippet', version: 1, madeAt: '2026-01-01T00:00:00.000Z', line: '', problems: [`Snippet could not read it: ${HOME}/shelf/hello`], items: [] }]
        }}
        uses={{ hello: [{ dir: `${HOME}/lamp`, project: 'lamp', item: 'box', version: 1 }] }}
        problem={null}
        sections={[]}
        place="shelf"
        filter={NO_FILTER}
        chosen={null}
        asking={null}
        onPlace={() => {}}
        onFilter={() => {}}
        onChoose={() => {}}
        onAsk={() => {}}
        onRemove={() => {}}
        onChangeFolder={() => {}}
      />
    )
    clean(html, '~/shelf')
    clean(html, '~/shelf/hello')
    clean(html, '~/lamp')
  })

  test('in the Projects room: the folder the question of the Trash names', () => {
    const project = { dir: `${HOME}/work/lamp`, name: 'lamp', openedAt: '2026-03-01T10:00:00.000Z', missing: false, archived: false }
    const props = { project, toolkits: [], busy: false, onOpen: () => {}, onForget: () => {}, onRename: async () => ({ ok: true as const }), onArchive: () => {}, onReveal: () => {}, onTrash: () => {} }
    const html = drive(ProjectTag, props, [
      (tree) => find(tree, (one) => one.props['aria-label'] === 'Menu of lamp').props.onClick(),
      (tree) => find(tree, (one) => one.type === ProjectMenu).props.onChoose('trash')
    ])
    expect(html).toContain('alertdialog')
    clean(html, 'Its folder, ~/work/lamp, goes to the system Trash')
  })

  test('in the Projects room: a project’s folder and its tooltip', () => {
    const html = renderToStaticMarkup(
      <ul>
        <ProjectTag project={{ dir: `${HOME}/work/lamp`, name: 'Desk lamp', openedAt: '2026-03-01T10:00:00.000Z', missing: true, archived: false }} toolkits={[]} busy={false} onOpen={() => {}} onForget={() => {}} onRename={async () => ({ ok: true })} onArchive={() => {}} onReveal={() => {}} onTrash={() => {}} />
      </ul>
    )
    clean(html, '~/work/lamp')
  })

  test('where a new project goes', () => {
    clean(renderToStaticMarkup(<NewName parent={`${HOME}/work`} proposed="lamp" busy={false} onCreate={() => {}} onLeave={() => {}} />), '~/work')
  })

  test('where a toolkit that is added comes from', () => {
    clean(renderToStaticMarkup(<AskedAbout asked={{ ask: 1, id: 'kit', name: 'Kit', version: '1.0.0', from: `${HOME}/kit`, bytes: 1 }} />), '~/kit')
  })

  test('in a notice, but not in the commands the person is to run as they stand', () => {
    const html = renderToStaticMarkup(
      <Notices notices={[{ id: 'n', text: `${HOME}/lamp/molda.json is gone`, how: { label: 'How', intro: `In ${HOME}/a`, steps: [{ words: `At ${HOME}/b`, commands: `cat ${HOME}/c` }] } }]} onDismiss={() => {}} />
    )
    for (const shown of ['~/lamp/molda.json is gone', 'In ~/a', 'At ~/b', `cat ${HOME}/c`]) expect(says(html)).toContain(shown)
    expect(says(html).split(HOME)).toHaveLength(2)
  })

  test('in the Toolkits room: what is wrong with a toolkit, and what a check found', () => {
    const toolkit = {
      id: 'kit', name: 'Kit', version: '1.0.0', description: '', builtIn: false, status: 'loaded', items: [], tools: [], agents: [], dependsOn: [],
      problem: `${HOME}/kit/main.js threw`,
      ui: { state: 'failed', problem: `${HOME}/kit/ui.js is gone` },
      manifestWarnings: [`icon: ${HOME}/kit/icon.svg is too large`],
      agentProblems: [`${HOME}/kit/agents: is not a folder`],
      others: [{ dir: 'kit-2', version: '0.9.0', builtIn: false, why: `${HOME}/kit-2 is older` }],
      readiness: { state: 'ready', checks: [{ id: 'uv', label: 'uv', ok: true, found: `${HOME}/.local/bin/uv` }, { id: 'k', label: `A key in ${HOME}/keys`, ok: false, fix: `Put it in ${HOME}/keys/k` }] }
    } as unknown as ToolkitState
    const html = renderToStaticMarkup(
      <ToolkitsRoom toolkits={[toolkit]} claude adding={false} downloading={null} problem={null} asked={null} onCheck={() => {}} onAction={() => {}} onCancelAction={() => {}} onRemove={() => {}} onRemoveOther={() => {}} onAdd={() => {}} onAnswer={() => {}} onCancelDownload={() => {}} />
    )
    for (const shown of ['~/kit/main.js threw', '~/kit/ui.js is gone', '~/kit/icon.svg', '~/kit/agents', '~/kit-2 is older', '~/.local/bin/uv', 'A key in ~/keys', 'Put it in ~/keys/k']) expect(says(html)).toContain(shown)
    expect(says(html)).not.toContain(HOME)
  })

  test('in what main refuses with, and in what the rooms are told did not work', () => {
    expect(reason(new Error(`The shelf at ${HOME}/shelf cannot be read`))).toBe('The shelf at ~/shelf cannot be read')
    actions.problem(`MOLDA cannot open ${HOME}/lamp as a project`)
    expect(store.getState().problem).toBe('MOLDA cannot open ~/lamp as a project')
  })

  test('in a tool’s line in the chat', () => {
    expect(toolLabel('Read', { file_path: `${HOME}/notes.md` }, { dir: `${HOME}/lamp`, home: homes() })).toBe('Read ~/notes.md')
  })
})
