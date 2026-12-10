import type { Notice, NoticeHow } from '../../shared/notice'
import { shownWords } from '../state/home'

/** What the person can do themselves, folded under its label: a notice's, and a check's in the Toolkits room. */
export function How({ label, intro, steps }: NoticeHow) {
  return (
    <details className="notice-how">
      <summary>{label}</summary>
      <p className="selectable">{shownWords(intro)}</p>
      {steps.map((step) => (
        <div key={step.words}>
          <p className="selectable">{shownWords(step.words)}</p>
          {/* The person runs these as they stand: they stay whole. */}
          {step.commands && <pre className="notice-commands">{step.commands}</pre>}
        </div>
      ))}
    </details>
  )
}

/** The banners under the bar. The element is there before anything is said, so that what is said later is announced. */
export function Notices({ notices, onDismiss }: { notices: readonly Notice[]; onDismiss: (id: string) => void }) {
  return (
    <div className="notices" role="status" data-region="notices">
      {notices.map((notice) => (
        <div key={notice.id} className="notice">
          <div className="notice-body">
            <p className="notice-text selectable">{shownWords(notice.text)}</p>
            {notice.how && <How {...notice.how} />}
          </div>
          <button type="button" className="molda-button molda-button-quiet" onClick={() => onDismiss(notice.id)}>
            Dismiss
          </button>
        </div>
      ))}
    </div>
  )
}
