import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SessionStatus, StartResult } from '../../shared/bridge'
import type { ProjectInfo } from '../../shared/project'
import { chatWidthShown } from '../../shared/chatWidth'
import { readCompareView } from '../../shared/compare'
import { chatWidthActions, connectChatWidth, useChosenChatWidth } from '../state/chatWidth'
import { useBrief } from '../state/brief'
import { chatActions, useChat } from '../state/chat'
import { connectColumns } from '../state/columns'
import { connectDisplay } from '../state/display'
import { connectProjectToolkits, projectToolkitActions, useProjectToolkits } from '../state/projectToolkits'
import { connectLook } from '../look'
import { buildActions, connectBuilds, useBuilds } from '../state/builds'
import { connectExports } from '../state/exports'
import { ExportRun, ExportScreen } from './ExportScreen'
import { connectItems, itemActions, useItems } from '../state/items'
import { connectJobs } from '../state/jobs'
import { connectMapZoom, mapZoomActions, useMapZoom } from '../state/mapZoom'
import { markActions, useMarks } from '../state/marks'
import { connectPictures, usePictures } from '../state/pictures'
import { projectPanelActions, useProjectPanel } from '../state/projectPanel'
import { projects } from '../state/projects'
import { connectNav, navActions, useNav } from '../state/nav'
import { actions, store, useStore } from '../state/store'
import { AssemblyPage } from './AssemblyPage'
import { BriefPage } from './brief/BriefPage'
import { AgentMark } from './chat/AgentMark'
import { ChatPane } from './chat/ChatPane'
import { useSaysChatMoved } from './chatMoved'
import { ChatResizer } from './chatResize'
import { ComparePage } from './ComparePage'
import { FolderOffer } from './FolderOffer'
import { useFolderOffers } from '../state/folderOffer'
import { ModelButton } from './chat/ModelMenu'
import { StartChat } from './chat/StartChat'
import { ItemAsk } from './ItemAsk'
import { ItemPage, viewShown } from './ItemPage'
import { Button } from './kit/Button'
import { ListedToolkits } from './Rooms'
import { MapPage } from './MapPage'
import { MarksList } from './MarksList'
import { Popover } from './Popover'
import { ProjectPanel } from './ProjectPanel'
import type { ProjectToolkitsProps } from './ProjectToolkits'
import { ToolkitsButton } from './ToolkitsButton'
import { QuestionCard } from './QuestionCard'
import { reason } from './reason'
import { shownWords } from '../state/home'
import { ShowOffer, ShowPill } from './ShowPill'
import { useMenu } from './useMenu'
import { useWindowWidth } from './useWindowWidth'

/** The question a start was refused with, and what was asked for, to do it again once the person has answered. */
interface Asked {
  files: string[]
  resume: boolean
  /** Which asking this is: each takes the focus once. */
  n: number
}

/**
 * The open project: on the left the page that is open (the Map, the Assembly or an item), and on the right Claude Code
 * working on it, as a chat. One session at a time. It is drawn anew for each project (`key`), so nothing of one
 * project's session is left over in another's.
 */
export function ProjectScreen({ project }: { project: ProjectInfo }) {
  const session = useStore((s) => s.session)
  const agentReplaced = useStore((s) => s.agentReplaced)
  const chat = useChat(session?.sessionId)
  const [resumable, setResumable] = useState(false)
  const [starting, setStarting] = useState(false)
  const [asked, setAsked] = useState<Asked | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const askings = useRef(0)
  /** What main has said each session's status is: some of it comes before `start` has answered with the session. */
  const told = useRef(new Map<string, SessionStatus>())
  /** False once the screen is gone, with its project: what is answered after that is of no one here. */
  const here = useRef(true)
  const toolkits = useProjectToolkits((s) => s)
  useEffect(() => connectProjectToolkits(), [])
  const windowWidth = useWindowWidth()
  const chatWidth = chatWidthShown(useChosenChatWidth(), windowWidth)
  useEffect(() => connectChatWidth(), [])
  useEffect(() => connectColumns(), [])
  useEffect(() => connectDisplay(), [])
  useEffect(() => connectMapZoom(project.dir), [project.dir])
  useSaysChatMoved(chatWidth, windowWidth)
  useEffect(() => connectNav(project.id), [project.id])
  useEffect(() => connectLook(project.id), [project.id])
  // Here, and not in a page: the status line and every scene say how the builds stand.
  useEffect(() => connectBuilds(project.id), [project.id])
  useEffect(() => connectJobs(project.id), [project.id])
  useEffect(() => connectPictures(project.id), [project.id])
  useEffect(() => connectExports(project.id), [project.id])
  const offer = useNav((s) => s.offer)

  useEffect(() => {
    here.current = true
    const readResumable = (): Promise<unknown> =>
      window.molda.session.current(project.id).then(
        ({ running, resumable: can }) => {
          if (!here.current) return
          setResumable(can)
          // The session already running here: the window was loaded again.
          if (running && store.getState().session === null) actions.setSession({ sessionId: running.sessionId, status: told.current.get(running.sessionId) ?? running.status })
        },
        () => {}
      )
    const off = window.molda.session.onStatus((m) => {
      told.current.set(m.sessionId, m.status)
      if (store.getState().session?.sessionId === m.sessionId) actions.setSession(m)
      if (m.status === 'exited') void readResumable()
    })
    void readResumable()
    return () => {
      here.current = false
      off()
    }
  }, [project.id])

  const live = session !== null && session.status !== 'exited'
  // What the list says of the running chat is another once a chat begins or ends.
  useEffect(() => void projectToolkitActions.refresh(), [session?.sessionId, live])

  const take = (result: StartResult, resume: boolean): void => {
    if ('refused' in result) {
      if (result.question) setAsked({ files: result.question.files, resume, n: (askings.current += 1) })
      else setProblem(shownWords(result.refused))
      return
    }
    const before = store.getState().session
    if (before && before.sessionId !== result.sessionId) chatActions.drop(before.sessionId)
    actions.setSession({ sessionId: result.sessionId, status: told.current.get(result.sessionId) ?? result.status })
  }

  /** One start at a time. The session there is, if it runs, is ended first. */
  const start = async (resume: boolean, first?: () => Promise<void>): Promise<void> => {
    setStarting(true)
    setProblem(null)
    setAsked(null)
    try {
      await first?.()
      const running = store.getState().session
      if (running && running.status !== 'exited') await window.molda.session.stop(running.sessionId)
      // Said before the start: a change made while it is under way offers a restart of its own.
      projectToolkitActions.restarted()
      const result = await window.molda.session.start(project.id, { resume })
      if (here.current) take(result, resume)
    } catch (e) {
      if (here.current) setProblem(reason(e))
    } finally {
      if (here.current) setStarting(false)
    }
  }

  const stop = (): void => {
    if (session) window.molda.session.stop(session.sessionId).catch((e: unknown) => setProblem(reason(e)))
  }

  /** What the list of toolkits is drawn from, at the head of the chat and in the project's panel. */
  const toolkitList: ProjectToolkitsProps | null = toolkits.list && {
    toolkits: toolkits.list,
    busy: toolkits.busy || starting,
    problem: toolkits.problem,
    offerRestart: toolkits.restart && live,
    onSet: (id, on) => void projectToolkitActions.set(id, on),
    onRestart: () => void start(true),
    onNewChat: () => void start(false),
    onOpen: navActions.showToolkit,
    onRoom: navActions.showToolkits
  }

  return (
    <main className="project-screen" style={{ '--chat-width': `${chatWidth}px` } as CSSProperties}>
      <div className="project-page">
        <Page project={project} />
        <ItemAsk projectId={project.id} />
      </div>
      <section className="project-chat" data-region="session" aria-label="Session">
        <ChatResizer width={chatWidth} windowWidth={windowWidth} onShow={chatWidthActions.show} onKeep={chatWidthActions.keep} />
        <header className="session-head">
          <h1 className="session-title">
            <AgentMark replaced={agentReplaced} />
          </h1>
          {toolkitList && <ToolkitsButton {...toolkitList} onShow={() => void projectToolkitActions.refresh()} />}
          <span className="spacer" />
          {session && chat && chat.models.length > 0 && (
            <ModelButton sessionId={session.sessionId} model={chat.meta.model} models={chat.models} mode={chat.meta.permissionMode} effort={chat.meta.effort} live={live} />
          )}
          {session && <More live={live} resumable={resumable} disabled={starting} onResume={() => void start(true)} onNew={() => void start(false)} onStop={stop} />}
        </header>
        <div className="session-body">
          {session ? (
            <ChatPane key={session.sessionId} sessionId={session.sessionId} live={live} working={session.status === 'working' || session.status === 'needs_input'} project={project.id} dir={project.dir} />
          ) : (
            <StartChat project={project} resumable={resumable} starting={starting} onStart={(resume) => void start(resume)} />
          )}
          {asked && (
            <QuestionCard
              files={asked.files}
              asked={`trust ${project.id} ${asked.n}`}
              disabled={starting}
              onTrust={() => void start(asked.resume, () => window.molda.session.trust(project.id))}
              onNotNow={() => setAsked(null)}
            />
          )}
          {problem !== null && (
            <p className="session-problem selectable" role="alert">
              {problem}
            </p>
          )}
        </div>
        <ShowOffer offer={offer} onShow={() => void navActions.accept().catch((e: unknown) => setProblem(reason(e)))} onNotNow={navActions.dismiss} />
      </section>
      <Settings project={project} toolkits={toolkitList} />
    </main>
  )
}

/** The project's panel, while it is open, in the place the bar keeps for it after the name. */
function Settings({ project, toolkits }: { project: ProjectInfo; toolkits: ProjectToolkitsProps | null }) {
  const { dir, name } = project
  const { slot, button } = useProjectPanel((s) => s)
  const busy = useStore((s) => s.busy)
  const zoom = useMapZoom(dir)
  const open = button !== null
  // What it says of the toolkits is asked for anew as it opens.
  useEffect(() => {
    if (open) void projectToolkitActions.refresh()
  }, [open])
  if (!button || !slot) return null
  return createPortal(
    <ProjectPanel
      anchor={button}
      name={name}
      dir={dir}
      rename={(next) => projects.rename(dir, next)}
      onReveal={() => void projects.reveal(dir)}
      toolkits={toolkits}
      zoom={zoom ?? 1}
      onFullZoom={() => mapZoomActions.keep(dir, 1)}
      busy={busy}
      onCloseProject={() => void projects.close()}
      onClose={projectPanelActions.close}
    />,
    slot
  )
}

/**
 * The page that is open (`state/nav.ts`), with the project's items heard from while its screen is up, over it what
 * says Claude took the view, and under it the marks. A view of an item that is listed no more, or of an Assembly of
 * none, shows the Map. Main is told which view is on show.
 */
function Page({ project }: { project: ProjectInfo }) {
  const { id: projectId, dir } = project
  const { entries, links, refusal } = useBrief(projectId)
  const items = useItems((s) => s.list)
  const kinds = useItems((s) => s.kinds)
  const making = useItems((s) => s.making)
  const problem = useItems((s) => s.problem)
  useEffect(() => connectItems(projectId), [projectId])
  const builds = useBuilds((all) => all)
  const view = useNav((s) => s.view)
  const pictures = usePictures()
  const mapZoom = useMapZoom(dir)
  const showing = useNav((s) => s.showing)
  const comparing = readCompareView(view)
  const compared = items?.find((one) => one.id === comparing?.item)
  const [name, viewId = null] = view.split('/')
  const assembly = view === 'assembly' && items !== null && items.length > 0
  const item = items?.find((one) => one.id === name)
  const tab = item && viewShown(item, viewId)?.id
  const exporting = view === 'export' && items !== null && items.length > 0
  const briefing = view === 'brief'
  const looking = briefing ? 'brief' : assembly ? 'assembly' : exporting ? 'export' : compared ? view : item ? (tab ? `${item.id}/${tab}` : item.id) : 'map'
  useEffect(() => window.molda.view.looking(projectId, looking), [projectId, looking])
  const toolkit = useNav((s) => s.toolkit)
  const offers = useFolderOffers(projectId)
  // The Toolkits room in the page's place. The project stays open, its chat beside, and the view is the one left.
  if (toolkit !== null) {
    return (
      <>
        <div className="project-room-bar">
          <Button variant="quiet" onClick={navActions.leaveToolkit}>
            Back to the project
          </Button>
        </div>
        <div className="room">
          <ListedToolkits at={toolkit || undefined} />
        </div>
      </>
    )
  }
  // What the toolkits know of the folder, in the page's place until the person answers; the chat stands beside.
  if (offers) {
    return <FolderOffer offers={offers} onTake={(toolkits) => window.molda.folders.take(projectId, toolkits)} onLeave={() => window.molda.folders.leave(projectId)} />
  }
  return (
    <>
      <ShowPill showing={showing} onBack={navActions.back} />
      {briefing ? (
        // Anew for each project: no filter or typed words of one's are in the next.
        <BriefPage key={projectId} />
      ) : assembly ? (
        <AssemblyPage items={items} builds={builds} problem={problem} onPlace={(itemId) => void itemActions.place(projectId, itemId)} onMap={() => navActions.go('map')} />
      ) : exporting ? (
        <ExportScreen projectId={projectId} onMap={() => navActions.go('map')} />
      ) : comparing && compared ? (
        // Drawn anew for each pair, so nothing of one comparison is in the next.
        <ComparePage key={view} projectId={projectId} item={compared} from={comparing.from} to={comparing.to} onMap={() => navActions.go('map')} />
      ) : item ? (
        <ItemPage key={item.id} item={item} view={viewId} onView={(next) => navActions.go(`${item.id}/${next}`)} onMap={() => navActions.go('map')} exportButton={<ExportRun projectId={projectId} item={item.id} />} />
      ) : (
        <MapPage
          // Anew for each project: what is open or typed on one's Map is not in the next.
          key={projectId}
          projectId={projectId}
          pictures={pictures}
          zoom={mapZoom}
          onZoom={(zoom) => mapZoomActions.keep(dir, zoom)}
          brief={{
            entries,
            links,
            refusal,
            onAddLink: (link) => window.molda.links.add(projectId, link),
            onEditLink: (linkId, says) => window.molda.links.edit(projectId, linkId, says)
          }}
          items={items}
          kinds={kinds}
          making={making}
          problem={problem}
          builds={builds}
          onRebuild={(itemId) => void buildActions.rebuild(projectId, itemId)}
          loadBuilds={(itemId) => window.molda.builds.list(projectId, itemId)}
          onCompare={navActions.compare}
          onOpen={navActions.go}
          onWaiting={navActions.showWaiting}
          onSay={navActions.showSaying}
          onCreate={(spec) => itemActions.create(projectId, spec)}
          exportAll={<ExportRun projectId={projectId} item={null} />}
        />
      )}
      <Marks items={items?.map((item) => item.id)} />
    </>
  )
}

/** The marks still open. Until the items are listed, none is said to be missing. */
function Marks({ items }: { items: string[] | undefined }) {
  const marks = useMarks((s) => s.list)
  const problem = useMarks((s) => s.problem)
  const toWrite = useMarks((s) => s.toWrite)
  return (
    <MarksList
      toWrite={toWrite}
      onWriting={markActions.writing}
      marks={marks}
      items={items ?? marks.map((mark) => mark.item)}
      problem={problem}
      onNote={(id, note) => void markActions.edit(id, note)}
      onResolve={(id) => void markActions.resolve(id)}
    />
  )
}

/** The header's "More": Resume once a session has ended, New session, and Stop, which ends the one that runs. */
function More({ live, resumable, disabled, onResume, onNew, onStop }: { live: boolean; resumable: boolean; disabled: boolean; onResume: () => void; onNew: () => void; onStop: () => void }) {
  const { shown, setShown, button, menu, onKeyDown } = useMenu()
  /** An item is chosen: the menu goes, and the act is made. */
  const choose = (act: () => void) => (): void => {
    setShown(false)
    act()
  }
  return (
    <>
      <button ref={button} type="button" className="molda-button molda-button-quiet session-more" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={shown} onClick={() => setShown(!shown)}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.25" />
          <circle cx="8" cy="8" r="1.25" />
          <circle cx="12.5" cy="8" r="1.25" />
        </svg>
      </button>
      {shown && (
        <Popover anchor={button.current} width={224} role="presentation" className="session-more-card" onClose={() => setShown(false)}>
          <div ref={menu} className="session-more-menu" role="menu" aria-label="More" onKeyDown={onKeyDown}>
            {!live && resumable && (
              <button type="button" role="menuitem" className="menu-item" disabled={disabled} title="Go on with the conversation that ended" onClick={choose(onResume)}>
                Resume
              </button>
            )}
            <button type="button" role="menuitem" className="menu-item" disabled={disabled} title={live ? 'End this session and begin another conversation' : 'Begin another conversation'} onClick={choose(onNew)}>
              New session
            </button>
            {live && (
              <button type="button" role="menuitem" className="menu-item" disabled={disabled} title="End this session. Its conversation can be resumed" onClick={choose(onStop)}>
                Stop
              </button>
            )}
          </div>
        </Popover>
      )}
    </>
  )
}
