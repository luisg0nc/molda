import { useEffect } from 'react'
import { connectPreviewDraw } from './previewDraw'
import { connectAwayBuilds } from './state/awayBuilds'
import { connectBrief } from './state/brief'
import { connectChat } from './state/chat'
import { connectLeaveAsk } from './state/leaveAsk'
import { connectMarks } from './state/marks'
import { connectNotices, noticeActions, useNotices } from './state/notices'
import { connectProjects } from './state/projects'
import { connectSceneTools } from './state/sceneTools'
import { connectSelection } from './state/selection'
import './state/testHooks'
import { useStore } from './state/store'
import { connectToolkitUis } from './toolkits/uiLoader'
import { connectToolkits } from './state/toolkits'
import { usageActions } from './state/usage'
import { LeaveAsk } from './ui/LeaveAsk'
import { Notices } from './ui/Notices'
import { ProjectScreen } from './ui/ProjectScreen'
import { Rooms } from './ui/Rooms'
import { StatusLine } from './ui/StatusLine'
import { TitleBar } from './ui/TitleBar'

/** The window: the bar and under it what main has to say, then the rooms, or the open project and the status line under it. */
export function App() {
  const project = useStore((s) => s.project)
  const notices = useNotices()
  // What main tells is heard from the start, before anything is asked for.
  useEffect(() => {
    const offChat = connectChat()
    const offProjects = connectProjects()
    const offNotices = connectNotices()
    // The long builds that go on in projects that were closed: the Projects room's, whenever it is shown.
    const offAway = connectAwayBuilds()
    const offToolkits = connectToolkits()
    const offToolkitUis = connectToolkitUis()
    const offSelection = connectSelection()
    const offMarks = connectMarks()
    const offBrief = connectBrief()
    const offPreviewDraw = connectPreviewDraw()
    // Whatever the window shows: a quit may be asked about from any room.
    const offLeaveAsk = connectLeaveAsk()
    // Before any project is open, so that its Escape is heard ahead of every scene's.
    const offSceneTools = connectSceneTools(window)
    return () => {
      offSceneTools()
      offChat()
      offProjects()
      offNotices()
      offAway()
      offToolkits()
      offToolkitUis()
      offSelection()
      offMarks()
      offBrief()
      offPreviewDraw()
      offLeaveAsk()
    }
  }, [])
  // What was drawn of one project's usage is put away with it.
  const projectId = project?.id
  useEffect(() => usageActions.refresh(), [projectId])

  return (
    <div className={project ? 'shell shell-project' : 'shell'}>
      <TitleBar />
      <Notices notices={notices} onDismiss={noticeActions.dismiss} />
      <LeaveAsk />
      {project ? (
        <>
          <ProjectScreen key={project.id} project={project} />
          <StatusLine />
        </>
      ) : (
        <Rooms />
      )}
    </div>
  )
}
