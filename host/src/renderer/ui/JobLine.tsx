// The long jobs in the status line.

import type { JobState } from '../../shared/jobs'

/** Each job that runs: what it is, the last line it said, and Cancel. */
export function StatusJobs({ jobs, onCancel }: { jobs: JobState[]; onCancel: (itemId: string) => void }) {
  return (
    <span className="status-jobs">
      {jobs.map(({ item, label, line, cancelling }) => (
        <span key={item} className="status-job">
          {/* Announced as it comes; its lines are not, which may be many. */}
          <span className="status-job-name" role="status">
            {label} for {item}
          </span>
          {line !== null && (
            <span className="status-job-line" title={line}>
              {line}
            </span>
          )}
          <button type="button" className="status-job-cancel" aria-label={`Cancel ${label} for ${item}`} disabled={cancelling} onClick={() => onCancel(item)}>
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
        </span>
      ))}
    </span>
  )
}
