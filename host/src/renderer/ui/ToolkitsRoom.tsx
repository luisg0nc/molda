import { useEffect, useRef, useState } from 'react'
import { APP_TITLE } from '../../shared/app'
import { blockers, setupSteps, waitingFor } from '../../shared/readiness'
import type { ActionState, AddHow, CheckState, ToolkitQuestion, ToolkitState } from '../../shared/toolkits'
import { shownWords } from '../state/home'
import type { Downloading } from '../state/toolkits'
import { AddToolkit } from './AddToolkit'
import { Confirm } from './Confirm'
import { How } from './Notices'
import { useHang } from './hang'
import { Button } from './kit/Button'
import { Chip } from './kit/Chip'
import { Pegboard } from './kit/Pegboard'
import { Tag, type TagTone } from './kit/Tag'
import { ToolkitLogo } from './ToolkitLogo'

export interface ToolkitsRoomProps {
  /** The toolkits as main lists them; null until it has. */
  toolkits: readonly ToolkitState[] | null
  /** Whether Claude Code is on this computer; null until main has said. */
  claude: boolean | null
  adding: boolean
  downloading: Downloading | null
  onCancelDownload: () => void
  problem: string | null
  /** What to ask before a toolkit is added. */
  asked: ToolkitQuestion | null
  onCheck: (id: string) => void
  /** The button of a check's action. */
  onAction: (id: string, actionId: string) => void
  onCancelAction: (id: string) => void
  onRemove: (id: string) => void
  /** The person has said yes to removing an added copy that is not the one in use. */
  onRemoveOther: (id: string, dir: string) => void
  onAdd: (how: AddHow) => void
  onAnswer: (yes: boolean) => void
  /** The id of the toolkit the room is shown at: its tag is brought into sight and takes the focus. */
  at?: string
  /** The person's choice of where a toolkit's engines run. A change while it builds is refused with the items that build. */
  onEngineIn?: (id: string, where: 'native' | 'container', opts?: { stopBuilds?: boolean }) => Promise<EngineAnswer>
}

type EngineAnswer = { ok: true } | { ok: false; problem: string; building?: string[] }

type Tone = 'ok' | 'warn' | 'fail' | 'wait'

/** A toolkit with its words that may name a path as they are shown. What it is asked about by, its folder, stays whole. */
function asShown(toolkit: ToolkitState): ToolkitState {
  const may = (words: string | undefined): string | undefined => (words === undefined ? undefined : shownWords(words))
  return {
    ...toolkit,
    problem: may(toolkit.problem),
    ui: toolkit.ui && { ...toolkit.ui, problem: may(toolkit.ui.problem) },
    manifestWarnings: toolkit.manifestWarnings?.map(shownWords),
    agentProblems: toolkit.agentProblems.map(shownWords),
    others: toolkit.others?.map((other) => ({ ...other, why: shownWords(other.why) })),
    readiness: { ...toolkit.readiness, checks: toolkit.readiness.checks.map((check) => ({ ...check, label: shownWords(check.label), found: may(check.found), fix: may(check.fix) })) }
  }
}

/** Which folder of an id one is: its version, and how it got here. */
const which = ({ version, builtIn }: { version: string; builtIn: boolean }): string => `${version}, ${builtIn ? `came with ${APP_TITLE}` : 'added'}`

/** How a toolkit stands, in a word or three. `all` is the list it is in: what it waits on is what of it is not loaded. */
function standing(toolkit: ToolkitState, all: readonly ToolkitState[]): [Tone, string] {
  if (toolkit.status === 'failed') return ['fail', 'Did not load']
  if (toolkit.status === 'blocked') {
    const unmet = toolkit.dependsOn.filter((id) => !all.some((other) => other.id === id && other.status === 'loaded'))
    return ['fail', `Needs ${(unmet.length ? unmet : toolkit.dependsOn).join(' and ')}`]
  }
  const { state, checks } = toolkit.readiness
  if (state === 'ready') return ['ok', 'Ready']
  if (state === 'no-answer') return ['fail', 'Did not answer']
  if (state !== 'needs') return ['wait', 'Checking']
  if (setupSteps(checks)) return ['warn', 'Not set up yet']
  // A check that waits is not counted: what it waits for is. Nor is an optional one that nothing required waits for.
  const missing = blockers(checks).length
  return ['warn', `Needs ${missing} ${missing === 1 ? 'thing' : 'things'}`]
}

/** The tag's tone for each way a toolkit stands: one that needs a thing wants the person. */
const TAGS: Record<Tone, TagTone> = { ok: 'plain', wait: 'plain', warn: 'waiting', fail: 'failed' }

/** What an action said, the newest in sight. */
function Said({ lines }: { lines: string[] }) {
  const log = useRef<HTMLPreElement>(null)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [lines])
  return (
    <pre ref={log} className="toolkit-said selectable" role="log">
      {lines.map(shownWords).join('\n')}
    </pre>
  )
}

/** How a check reads, and its mark. One that waits and one that is a first-run step are no failures to the eye. */
const MARKS = { ok: '✓', wait: '·', setup: '○', warn: '✗', fail: '✗' } as const

interface CheckProps {
  check: CheckState
  /** The label of the check this one waits for, of one that waits. */
  waitsFor: string | undefined
  /** It is a first-run step of a toolkit that is not set up yet. */
  step: boolean
  /** The toolkit's action under way, or its last. */
  action: ActionState | undefined
  checking: boolean
  onAction: (actionId: string) => void
  onCancel: () => void
}

function Check({ check, waitsFor, step, action, checking, onAction, onCancel }: CheckProps) {
  const waiting = waitsFor !== undefined
  // There is nothing to press, nor to fix, for one that waits.
  const button = waiting ? undefined : check.action
  const working = Boolean(button && action?.running && action.check === check.id && action.id === button.id)
  // A failed optional check stops no more than what needs it: it reads softer than one the toolkit needs.
  const tone: keyof typeof MARKS = check.ok ? 'ok' : waiting ? 'wait' : step ? 'setup' : check.optional ? 'warn' : 'fail'
  const fix = !check.ok && !waiting && check.fix !== undefined ? <p className="toolkit-fix">{check.fix}</p> : null
  return (
    <li data-ok={check.ok} data-tone={tone}>
      <p className="toolkit-check-label">
        {MARKS[tone]} {check.label}
        {check.ok && check.found !== undefined && <span className="toolkit-found"> {check.found}</span>}
      </p>
      {waiting && <p className="toolkit-waits">Waits for {waitsFor}</p>}
      {!check.ok && !waiting && check.how && <How {...check.how} />}
      {tone === 'warn' && (
        <div>
          <Chip>Optional</Chip>
        </div>
      )}
      {fix && tone === 'fail' ? (
        <details className="toolkit-how">
          <summary>How to fix it</summary>
          {fix}
        </details>
      ) : (
        fix
      )}
      {button && (
        <div className="toolkit-actions toolkit-check-action">
          {/* One action at a time for a toolkit. */}
          <Button variant={tone === 'setup' ? 'accent' : 'line'} disabled={checking || action?.running === true} onClick={() => onAction(button.id)}>
            {working ? 'Working…' : button.label}
          </Button>
          {working && (
            <Button variant="quiet" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      )}
      {action?.check === check.id && action.lines.length > 0 && <Said lines={action.lines} />}
    </li>
  )
}

const RUNTIMES = { docker: 'Docker', podman: 'Podman' } as const

interface EngineChoiceProps {
  name: string
  engine: NonNullable<ToolkitState['engine']>
  onChoose?: (where: 'native' | 'container', opts?: { stopBuilds?: boolean }) => Promise<EngineAnswer>
}

/** Where a toolkit's engine runs on this computer, for one whose manifest offers a container for it. */
function EngineChoice({ name, engine, onChoose }: EngineChoiceProps) {
  const [problem, setProblem] = useState<string | null>(null)
  /** The change the person is asked about, while a build of it runs. */
  const [asking, setAsking] = useState<{ where: 'native' | 'container'; problem: string } | null>(null)
  const choose = async (where: 'native' | 'container', opts?: { stopBuilds?: boolean }): Promise<void> => {
    setProblem(null)
    const answer = await onChoose?.(where, opts)
    if (!answer || answer.ok) return
    if (answer.building && !opts?.stopBuilds) setAsking({ where, problem: answer.problem })
    else setProblem(answer.problem)
  }
  const size = engine.megabytes === undefined ? '' : ` Its image is about ${engine.megabytes.toLocaleString('en-US')} MB to download.`
  const options = [
    { where: 'native' as const, label: 'On this computer', line: 'With the programs installed here.' },
    {
      where: 'container' as const,
      label: 'In a container',
      line: engine.runtime ? `With ${RUNTIMES[engine.runtime]}.${size}` : 'This needs Docker or Podman, and neither was found. Install one, then press Check again.'
    }
  ]
  return (
    <fieldset className="toolkit-engine">
      <legend className="toolkit-mini">Where {name}&apos;s engine runs</legend>
      {options.map((option) => {
        const off = option.where === 'container' && engine.runtime === null && engine.where !== 'container'
        return (
          <label key={option.where} className="toolkit-engine-option" data-off={off || undefined}>
            <input
              type="radio"
              name={`engine-${name}`}
              aria-label={option.label}
              checked={engine.where === option.where}
              disabled={off}
              onChange={() => void choose(option.where)}
            />
            <span>
              <span className="toolkit-engine-label">{option.label}</span>
              <span className="toolkit-more">{option.line}</span>
            </span>
          </label>
        )
      })}
      {problem && <p className="toolkit-problem selectable">{problem}</p>}
      {asking && (
        <Confirm
          label={asking.problem}
          accept="Stop it and change"
          cancel="Keep building"
          onAccept={() => {
            const { where } = asking
            setAsking(null)
            void choose(where, { stopBuilds: true })
          }}
          onCancel={() => setAsking(null)}
        >
          The build ends now, and the item builds again with its next change.
        </Confirm>
      )}
    </fieldset>
  )
}

interface OthersProps {
  name: string
  others: NonNullable<ToolkitState['others']>
  onRemove: (dir: string) => void
}

/** The other folders of a toolkit's id, under the one listed: which each is, why it is not the one running, and, of an added one, the way to remove it. */
function Others({ name, others, onRemove }: OthersProps) {
  /** The folder of the one the person is asked about removing. */
  const [asking, setAsking] = useState<string | null>(null)
  const asked = others.find((other) => other.dir === asking)
  return (
    <>
      <ul className="toolkit-others">
        {others.map((other) => (
          <li key={other.dir}>
            <p className="toolkit-more">Also here: {which(other)}</p>
            <p className="toolkit-more selectable">{other.why}</p>
            {!other.builtIn && (
              <Button variant="quiet" aria-label={`Remove ${name} ${other.version}, which is not in use`} onClick={() => setAsking(other.dir)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {asked && (
        <Confirm
          label={`Remove ${name} ${asked.version}?`}
          accept="Remove"
          cancel="Cancel"
          onAccept={() => {
            setAsking(null)
            onRemove(asked.dir)
          }}
          onCancel={() => setAsking(null)}
        >
          This deletes the copy of it you added. What runs now stays as it is, and so do your projects&rsquo; files.
        </Confirm>
      )}
    </>
  )
}

interface RowProps {
  toolkit: ToolkitState
  all: readonly ToolkitState[]
  onCheck: () => void
  onRemove: () => void
  onRemoveOther: (dir: string) => void
  onAction: (actionId: string) => void
  onCancelAction: () => void
  onEngineIn?: EngineChoiceProps['onChoose']
  /** The room is shown at this one. */
  here: boolean
}

function Row({ toolkit, all, onCheck, onRemove, onRemoveOther, onAction, onCancelAction, onEngineIn, here }: RowProps) {
  const about = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tag = about.current?.parentElement
    if (!here || !tag) return
    tag.focus({ preventScroll: true })
    tag.scrollIntoView({ block: 'nearest' })
  }, [here])
  /** The person is asked about removing the toolkit of this row. */
  const [removing, setRemoving] = useState(false)
  const [tone, words] = standing(toolkit, all)
  const loaded = toolkit.status === 'loaded'
  const checks = toolkit.readiness.checks
  // The first-run steps of one that is not set up yet come first. They are judged by the checks alone, so that they
  // stay steps while the checks run again.
  const steps = setupSteps(checks) ?? []
  const ordered = [...steps, ...checks.filter((check) => !steps.includes(check))]
  return (
    <Tag as="li" tone={TAGS[tone]} className="toolkit-row" data-toolkit={toolkit.id} tabIndex={here ? -1 : undefined}>
      <div ref={about} className="toolkit-about">
        <div className="toolkit-head">
          <ToolkitLogo name={toolkit.name} icon={toolkit.icon} size={32} />
          <h2 className="toolkit-name">{toolkit.name}</h2>
          {toolkit.version !== '' && <p className="toolkit-version num">{toolkit.version}</p>}
        </div>
        {toolkit.description !== '' && <p className="toolkit-description">{toolkit.description}</p>}
        {toolkit.problem !== undefined && <p className="toolkit-problem selectable">{toolkit.problem}</p>}
        {toolkit.ui?.state === 'failed' && <p className="toolkit-problem selectable">Its views did not load: {toolkit.ui.problem}</p>}
        {toolkit.manifestWarnings?.map((line) => (
          <p key={line} className="toolkit-warning selectable">
            Warning: {line}
          </p>
        ))}
        {loaded && toolkit.others !== undefined && <p className="toolkit-more">In use: {which(toolkit)}</p>}
        {toolkit.others !== undefined && <Others name={toolkit.name} others={toolkit.others} onRemove={onRemoveOther} />}
        {toolkit.items.length > 0 && <p className="toolkit-more">Brings: {toolkit.items.map((item) => item.name).join(', ')}</p>}
        {toolkit.agents.length > 0 && <p className="toolkit-more">Sub-agents: {toolkit.agents.map((agent) => `${agent.name} (${agent.model})`).join(', ')}</p>}
        {toolkit.agentProblems.map((line) => (
          <p key={line} className="toolkit-problem selectable">
            {line}
          </p>
        ))}
      </div>
      <div className="toolkit-side">
        <div className="toolkit-ready" data-tone={tone}>
          <p className="toolkit-status" data-tone={tone}>
            {words}
          </p>
          {/* One that is not loaded has no check to run. */}
          {loaded && (
            <Button disabled={toolkit.readiness.state === 'checking'} onClick={onCheck}>
              Check again
            </Button>
          )}
        </div>
        {loaded && toolkit.engine?.offers && <EngineChoice name={toolkit.name} engine={toolkit.engine} onChoose={onEngineIn} />}
        {(toolkit.dependsOn.length > 0 || checks.length > 0) && <p className="toolkit-mini">Depends on</p>}
        {toolkit.dependsOn.length > 0 && (
          <ul className="toolkit-deps">
            {toolkit.dependsOn.map((id) => {
              const other = all.find((one) => one.id === id)
              const there = other?.status === 'loaded'
              return (
                <li key={id} data-tone={there ? 'ok' : 'fail'}>
                  {other?.name ?? id} <span>{there ? 'Loaded' : 'Not loaded'}</span>
                </li>
              )
            })}
          </ul>
        )}
        {checks.length > 0 && (
          <ul className="toolkit-checks selectable">
            {ordered.map((check) => (
              <Check
                key={check.id}
                check={check}
                waitsFor={waitingFor(check, checks)?.label}
                step={steps.includes(check)}
                action={toolkit.action}
                checking={toolkit.readiness.state === 'checking'}
                onAction={onAction}
                onCancel={onCancelAction}
              />
            ))}
          </ul>
        )}
        {!toolkit.builtIn && (
          <div className="toolkit-actions">
            <Button variant="quiet" onClick={() => setRemoving(true)}>
              Remove
            </Button>
          </div>
        )}
        {removing && (
          <Confirm
            // One that was not taken may have no version.
            label={`Remove ${[toolkit.name, toolkit.version].filter(Boolean).join(' ')}?`}
            accept="Remove"
            cancel="Cancel"
            onAccept={() => {
              setRemoving(false)
              onRemove()
            }}
            onCancel={() => setRemoving(false)}
          >
            This takes the toolkit out and deletes its folder in {APP_TITLE}&rsquo;s data folder. Its environment and your projects&rsquo; files stay.
          </Confirm>
        )}
      </div>
    </Tag>
  )
}

/** The Toolkits room: what MOLDA itself needs, each toolkit and how it stands, and the way to add one. */
export function ToolkitsRoom({ toolkits, claude, adding, downloading, problem, asked, onCheck, onAction, onCancelAction, onRemove, onRemoveOther, onAdd, onAnswer, onCancelDownload, onEngineIn, at }: ToolkitsRoomProps) {
  const board = useHang('.toolkit-row, .toolkit-add')
  const host: [Tone, string] =
    claude === null ? ['wait', 'Checking'] : claude ? ['ok', 'Claude Code is ready'] : ['warn', `Claude Code was not found: install it, then start ${APP_TITLE} again`]
  return (
    <Pegboard className="rooms-board">
      <div ref={board} className="toolkits">
        <div className="toolkits-column">
          <header className="rooms-head">
            <div>
              <h1>Toolkits</h1>
              <p>Each toolkit teaches {APP_TITLE} one more kind of thing to make.</p>
            </div>
          </header>
          <ul className="toolkit-list">
            <Tag as="li" tone={TAGS[host[0]]} className="toolkit-row">
              <div className="toolkit-head">
                <h2 className="toolkit-name">{APP_TITLE}</h2>
              </div>
              <p className="toolkit-status" data-tone={host[0]}>
                {host[1]}
              </p>
            </Tag>
            {toolkits?.map(asShown).map((toolkit) => (
              <Row
                key={toolkit.id}
                here={toolkit.id === at}
                toolkit={toolkit}
                all={toolkits}
                onCheck={() => onCheck(toolkit.id)}
                onRemove={() => onRemove(toolkit.id)}
                onRemoveOther={(dir) => onRemoveOther(toolkit.id, dir)}
                onAction={(actionId) => onAction(toolkit.id, actionId)}
                onCancelAction={() => onCancelAction(toolkit.id)}
                {...(onEngineIn ? { onEngineIn: (where: 'native' | 'container', opts?: { stopBuilds?: boolean }) => onEngineIn(toolkit.id, where, opts) } : {})}
              />
            ))}
          </ul>
        </div>
        <AddToolkit adding={adding} downloading={downloading} problem={problem} asked={asked} onAdd={onAdd} onAnswer={onAnswer} onCancelDownload={onCancelDownload} />
      </div>
    </Pegboard>
  )
}
