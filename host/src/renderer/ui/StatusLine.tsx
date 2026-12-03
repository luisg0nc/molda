import { buildActions, useBuilds } from '../state/builds'
import { jobActions, useJobs } from '../state/jobs'
import { navActions } from '../state/nav'
import { useStore } from '../state/store'
import { StatusBuild, StatusLongBuilds } from './BuildLine'
import { StatusJobs } from './JobLine'
import { sessionWord } from './sessionWords'
import { UsageMeter } from './UsageMeter'

/**
 * The foot of a project's window: how its session stands at the left, then the build under way or the last that went wrong,
 * the long builds and the long jobs that run, what there is to say once, and the usage meter at the right.
 */
export function StatusLine() {
  const session = useStore((s) => s.session)
  const projectId = useStore((s) => s.project?.id)
  const notice = useStore((s) => s.notice)
  const builds = useBuilds((all) => all)
  const jobs = useJobs((running) => running)
  return (
    <footer className="status" data-region="status">
      <span className="status-session" role="status" data-status={session?.status}>
        {session && <span className="status-dot" aria-hidden="true" />}
        {sessionWord(session?.status)}
      </span>
      <StatusBuild states={Object.values(builds)} onOpen={navActions.go} />
      <StatusLongBuilds states={Object.values(builds)} onOpen={navActions.go} onCancel={(itemId) => projectId && void buildActions.cancel(projectId, itemId)} />
      <StatusJobs jobs={jobs} onCancel={(itemId) => projectId && void jobActions.cancel(projectId, itemId)} />
      {/* There before anything is said, so that what is said later is announced. */}
      <span className="status-notice" role="status" title={notice ?? undefined}>
        {notice}
      </span>
      <UsageMeter />
    </footer>
  )
}
