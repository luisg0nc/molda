import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_ENTRY_TEXT } from '../../shared/brief'
import type { ChatAnswer } from '../../shared/chat'
import type { ProjectInfo } from '../../shared/project'
import { projectOf } from '../project'
import type { AgentAsk } from '../sessions/transport'
import { Questions, scopeOfQuestion } from './questions'
import { answerElsewhere, BriefStore } from './store'

let root: string
let project: ProjectInfo
let brief: BriefStore
let questions: Questions
let open: string | null
/** The stand-in for the session manager: the asks that are live, and every answer it was given. */
let live: Set<string>
let sent: Array<[string, string, ChatAnswer]>
let elsewhere: ReturnType<typeof vi.fn<typeof answerElsewhere>>

const scopes = { items: new Set(['box', 'arm']), links: new Set(['box-in-arm']) }
const notices = { notify: () => {} }

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-questions-')))
  await mkdir(join(root, 'lamp'))
  project = await projectOf(join(root, 'lamp'))
  open = project.dir
  live = new Set()
  sent = []
  brief = new BriefStore({ project: (id) => (id === project.id ? project : undefined), scopes: () => scopes, notices })
  await brief.open(project)
  elsewhere = vi.fn(answerElsewhere)
  questions = new Questions({
    brief,
    sessions: {
      // As the manager does: one that is not asked any more is passed over, and an end is told at once.
      answer(sessionId, requestId, answer) {
        sent.push([sessionId, requestId, answer])
        if (!live.delete(requestId)) return
        const answers = answer.allow ? (answer.updatedInput as { answers: Record<string, string> }).answers : undefined
        questions.ended(sessionId, requestId, answer.allow ? 'allowed' : 'denied', answers)
      },
      turnNow: () => ({ prompt: 'u1', conversation: 'c1' })
    },
    projectOf: (id) => (id === project.id ? project : undefined),
    openDir: () => open,
    scopes: () => scopes,
    notices,
    answerElsewhere: elsewhere
  })
})
afterEach(async () => {
  await brief.writing()
  await rm(root, { recursive: true, force: true })
})

const q = (question: string, header = 'Pick', labels = ['Screws', 'Snap fit'], multiSelect = false) => ({ question, header, options: labels.map((label) => ({ label, description: 'd' })), multiSelect })
const LID = 'box: Lid with screws or a snap fit?'
const LINK = 'How deep should it sit?'
const WHOLE = 'Which colour?'
const three = [q(LID, 'Lid'), q(LINK, 'box-in-arm', ['Shallow', 'Deep']), q(WHOLE, 'Colour', ['Red', 'Blue'], true)]

function ask(requestId: string, list: unknown[] = three, toolName = 'AskUserQuestion'): void {
  live.add(requestId)
  questions.asked('s1', project.id, { requestId, toolName, input: { questions: list } } as AgentAsk)
}
/** What the card does: the answer goes to the manager, which tells how the ask ended. */
function card(requestId: string, answers: Record<string, string> | null): void {
  if (!live.delete(requestId)) return
  if (answers) questions.ended('s1', requestId, 'allowed', answers)
  else questions.ended('s1', requestId, 'denied')
}
const entry = (id: string) => brief.list(project.id).find((one) => one.id === id)!
const state = (id: string) => entry(id).question!.state
const untold = async (): Promise<string[]> => {
  await brief.writing()
  return JSON.parse(await readFile(join(project.dir, '.molda', 'brief-state.json'), 'utf8')).untold
}

describe('what makes a question', () => {
  test('an AskUserQuestion makes one entry for each of its questions, by the agent, as asked', () => {
    ask('r1')
    expect(brief.list(project.id)).toEqual([
      { id: 'E1', kind: 'question', scope: { on: 'item', item: 'box' }, text: LID, by: 'agent', madeAt: expect.any(String), turn: { prompt: 'u1', conversation: 'c1' }, question: { options: ['Screws', 'Snap fit'], multi: false, state: 'open' } },
      expect.objectContaining({ id: 'E2', scope: { on: 'link', link: 'box-in-arm' }, text: LINK }),
      expect.objectContaining({ id: 'E3', scope: { on: 'project' }, text: WHOLE, question: { options: ['Red', 'Blue'], multi: true, state: 'open' } })
    ])
  })

  test('its scope is an id and a colon at the start, else a header that is an id, else the project', () => {
    const item = { on: 'item', item: 'box' }
    expect(scopeOfQuestion('box: Lid?', 'arm', scopes)).toEqual(item)
    expect(scopeOfQuestion('box-in-arm: Deep?', 'box', scopes)).toEqual({ on: 'link', link: 'box-in-arm' })
    expect(scopeOfQuestion('nobox: Lid?', 'Lid', scopes)).toEqual({ on: 'project' })
    expect(scopeOfQuestion('Lid for box: which?', undefined, scopes)).toEqual({ on: 'project' })
    expect(scopeOfQuestion('Lid?', 'box', scopes)).toEqual(item)
    expect(scopeOfQuestion('Lid?', 'Box', scopes)).toEqual({ on: 'project' })
    expect(scopeOfQuestion(' box: Lid?', 4, scopes)).toEqual({ on: 'project' })
  })

  test('a permission ask makes none', () => {
    ask('r1', three, 'Bash')
    expect(brief.list(project.id)).toEqual([])
  })

  test('one the brief cannot hold is left out and the rest are kept', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    ask('r1', [q('Only one choice?', 'x', ['Yes']), q(WHOLE), null])
    expect(brief.list(project.id).map((one) => one.text)).toEqual([WHOLE])
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  test('an ask in a project that is not open makes none and throws nothing', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => questions.asked('s1', 'other', { requestId: 'r1', toolName: 'AskUserQuestion', input: { questions: three } })).not.toThrow()
    log.mockRestore()
  })

  test('which entry belongs to which ask is never on file', async () => {
    ask('r-secret')
    await brief.writing()
    const text = await readFile(join(project.dir, '.molda', 'brief.json'), 'utf8')
    expect(text).not.toContain('r-secret')
    expect(text).not.toContain('s1')
  })
})

describe('how an ask ends in the chat', () => {
  const all = { [LID]: 'Snap fit', [LINK]: 'Deep', [WHOLE]: 'Red, Blue' }

  test('answered on the card, each closes with its answer, told', async () => {
    ask('r1')
    card('r1', all)
    expect(brief.list(project.id).map((one) => [one.question!.state, one.question!.answer, one.question!.where])).toEqual([
      ['answered', 'Snap fit', 'chat'],
      ['answered', 'Deep', 'chat'],
      ['answered', 'Red, Blue', 'chat']
    ])
    expect(await untold()).toEqual([])
    expect(brief.takeNews(project.id)).toEqual({ changed: [], answered: [] })
    expect(sent).toEqual([])
  })

  test('one the card gave no answer stays open, and a very long answer is cut', () => {
    ask('r1')
    card('r1', { [LID]: 'x'.repeat(MAX_ENTRY_TEXT + 5) })
    expect(entry('E1').question!.answer).toHaveLength(MAX_ENTRY_TEXT)
    expect(['E2', 'E3'].map(state)).toEqual(['open', 'open'])
  })

  test('denied on the card, each is dropped as declined in the chat', async () => {
    ask('r1')
    card('r1', null)
    await brief.writing()
    expect(brief.list(project.id).map((one) => [one.question!.state, one.question!.why])).toEqual(Array(3).fill(['dropped', 'Declined in the chat']))
  })

  test('cancelled, each stays open with no live ask', async () => {
    ask('r1')
    live.delete('r1')
    questions.ended('s1', 'r1', 'cancelled')
    expect(['E1', 'E2', 'E3'].map(state)).toEqual(['open', 'open', 'open'])
    // With no live ask, a list's answer is for the next prompt.
    expect(await questions.answer(project.dir, 'E1', 'Screws')).toMatchObject({ ok: true })
    expect(sent).toEqual([])
    expect(await untold()).toEqual(['E1'])
    expect(brief.takeNews(project.id).answered.map((one) => one.id)).toEqual(['E1'])
  })

  test("another session's ask with the same request id is another ask", () => {
    ask('r1', [q(WHOLE)])
    questions.ended('s2', 'r1', 'denied')
    expect(state('E1')).toBe('open')
  })
})

describe('answered in a list while the ask is live', () => {
  test('the CLI hears nothing until every question of the ask has an answer, and then all of them', async () => {
    ask('r1', [q(LID), q(WHOLE)])
    const first = await questions.answer(project.dir, 'E1', 'Snap fit')
    expect(first).toMatchObject({ ok: true, entry: { id: 'E1', question: { state: 'answered', answer: 'Snap fit', where: 'list' } } })
    expect(sent).toEqual([])
    expect(questions.chosen('s1', 'r1')).toEqual({ [LID]: 'Snap fit' })
    await questions.answer(project.dir, 'E2', 'Red')
    expect(sent).toEqual([['s1', 'r1', { allow: true, updatedInput: { answers: { [LID]: 'Snap fit', [WHOLE]: 'Red' } } }]])
    // The tool's result carried them: no prompt tells them again.
    expect(await untold()).toEqual([])
    expect(brief.list(project.id).map((one) => one.question!.where)).toEqual(['list', 'list'])
    expect(questions.chosen('s1', 'r1')).toEqual({})
  })

  test('the rest answered on the card, the list keeps its question and the CLI gets both', async () => {
    ask('r1', [q(LID), q(WHOLE)])
    await questions.answer(project.dir, 'E1', 'Snap fit')
    card('r1', { [LID]: 'Snap fit', [WHOLE]: 'Blue' })
    expect(entry('E1').question).toMatchObject({ answer: 'Snap fit', where: 'list' })
    expect(entry('E2').question).toMatchObject({ answer: 'Blue', where: 'chat' })
    expect(await untold()).toEqual([])
  })

  test('an answer the CLI never got is told in the next prompt, whether the ask is cancelled or denied', async () => {
    ask('r1', [q(LID), q(WHOLE)])
    ask('r2', [q('Again?'), q('And again?')])
    await questions.answer(project.dir, 'E1', 'Snap fit')
    await questions.answer(project.dir, 'E3', 'Screws')
    live.delete('r1')
    questions.ended('s1', 'r1', 'cancelled')
    card('r2', null)
    expect(['E2', 'E4'].map(state)).toEqual(['open', 'dropped'])
    expect(entry('E3').question).toMatchObject({ state: 'answered', answer: 'Screws' })
    expect(await untold()).toEqual(['E1', 'E3'])
  })

  test('and one the CLI was given another answer for is told too', async () => {
    ask('r1', [q(LID), q(WHOLE)])
    await questions.answer(project.dir, 'E1', 'Snap fit')
    card('r1', { [LID]: 'Screws', [WHOLE]: 'Blue' })
    expect(entry('E1').question!.answer).toBe('Snap fit')
    expect(await untold()).toEqual(['E1'])
  })

  test('an answer that cannot be written is refused and held no more', async () => {
    ask('r1', [q(LID), q(WHOLE)])
    await brief.writing()
    const file = join(project.dir, '.molda', 'brief.json')
    await writeFile(file, `${await readFile(file, 'utf8')} `)
    expect(await questions.answer(project.dir, 'E1', 'Snap fit')).toMatchObject({ ok: false, refusal: expect.stringContaining('was changed outside MOLDA') })
    expect(questions.chosen('s1', 'r1')).toEqual({})
  })

  test('a refusal of the brief is the answer: no entry, no question, an empty answer', async () => {
    await brief.add(project.id, { kind: 'decision', scope: { on: 'project' }, text: 't' }, { by: 'person' })
    ask('r1', [q(LID)])
    for (const [id, said] of [['E9', 'Yes'], ['E1', 'Yes'], ['E2', '  ']]) {
      expect(await questions.answer(project.dir, id, said)).toMatchObject({ ok: false, refusal: expect.any(String) })
    }
    expect(sent).toEqual([])
  })
})

// Review Focus 4.
describe('answered in the chat and in a list at once', () => {
  test('card then list in one tick: the card wins, the list is refused in words, and the list sends nothing', async () => {
    ask('r1', [q(LID)])
    // The card's own call of the manager, which is the one call the request gets.
    const calls = (): void => card('r1', { [LID]: 'Snap fit' })
    calls()
    const listed = questions.answer(project.dir, 'E1', 'Screws')
    expect(await listed).toEqual({ ok: false, refusal: 'Already answered in the chat: "Snap fit".' })
    expect(sent).toEqual([])
    expect(entry('E1').question).toMatchObject({ answer: 'Snap fit', where: 'chat' })
  })

  test('list then card in one tick: the list wins, the CLI is answered once, and the card changes nothing', async () => {
    ask('r1', [q(LID)])
    const listed = questions.answer(project.dir, 'E1', 'Screws')
    card('r1', { [LID]: 'Snap fit' })
    expect(await listed).toMatchObject({ ok: true })
    expect(sent).toHaveLength(1)
    expect(entry('E1').question).toMatchObject({ answer: 'Screws', where: 'list' })
  })

  test('two lists in one tick: one answer, one refusal that says where', async () => {
    ask('r1', [q(LID)])
    const both = await Promise.all([questions.answer(project.dir, 'E1', 'Screws'), questions.answer(project.dir, 'E1', 'Snap fit')])
    expect(both.map((one) => one.ok)).toEqual([true, false])
    expect(both[1]).toEqual({ ok: false, refusal: 'Already answered in the list: "Screws".' })
    expect(sent).toHaveLength(1)
  })

  test('the list answer arriving as the turn is stopped is kept for the next prompt', async () => {
    ask('r1', [q(LID)])
    live.delete('r1')
    questions.ended('s1', 'r1', 'cancelled')
    expect(await questions.answer(project.dir, 'E1', 'Screws')).toMatchObject({ ok: true })
    expect(sent).toEqual([])
    expect(await untold()).toEqual(['E1'])
  })

  test('a manager that no longer takes the answer leaves it for the next prompt', async () => {
    ask('r1', [q(LID)])
    live.delete('r1') // the session was told to end: it passes the answer over, and gives the ask up when it leaves
    await questions.answer(project.dir, 'E1', 'Screws')
    questions.ended('s1', 'r1', 'cancelled')
    expect(sent).toHaveLength(1)
    expect(await untold()).toEqual(['E1'])
  })
})

describe('a project that is not open', () => {
  test('is answered through answerElsewhere, by its folder', async () => {
    ask('r1', [q(WHOLE)])
    await brief.writing()
    brief.keepOnly(null)
    open = null
    const got = await questions.answer(project.dir, 'E1', 'Red')
    expect(got).toMatchObject({ ok: true, entry: { id: 'E1', question: { answer: 'Red', where: 'list' } } })
    expect(elsewhere).toHaveBeenCalledWith(project, 'E1', 'Red', notices)
    expect(await untold()).toEqual(['E1'])
    expect(await questions.answer(project.dir, 'E1', 'Blue')).toEqual({ ok: false, refusal: 'Already answered in the list: "Red".' })
  })

  test('and the open one is not', async () => {
    ask('r1', [q(WHOLE)])
    await questions.answer(project.dir, 'E1', 'Red')
    expect(elsewhere).not.toHaveBeenCalled()
  })

  test('a folder that is not there is refused', async () => {
    expect(await questions.answer(join(root, 'gone'), 'E1', 'Red')).toMatchObject({ ok: false, refusal: expect.any(String) })
    expect(elsewhere).not.toHaveBeenCalled()
  })
})
