---
paths:
  - "host/src/main/{jobs,compare}*.ts"
  - "host/src/shared/{jobs,compare}*.ts"
  - "host/src/renderer/state/jobs*.ts"
  - "host/src/renderer/ui/{JobLine,StatusLine,ComparePage}*.tsx"
  - "host/src/main/toolkits/mainHost*.ts"
  - "host/e2e/{jobs,compare,tornoCompare}.spec.ts"
---

## Jobs, Compare and engines

- `main/jobs.ts`: one job for each item, apart from builds: it holds no turn and no build waits for it. Held in memory
  only. The status line shows it with Cancel; the host tools `jobs` and `builds` say it; the next prompt says how it
  ended, once (5 jobs at most, `JOBS_LIMIT` 1500 characters). The newest 200 lines are kept. Its signal aborts on
  Cancel, quit, failed exit, release, the toolkit switched off in the project, its item removed and the project closed.
  None starts for a toolkit switched off, whatever the session was given. Its problems are read, cut and numbered as a
  build's are (`builds/answer.ts`, `problemLines`), `code` and `at` with them; a place's data over 4 KB or not JSON
  fails the job. `show` takes one by `problem` with `job: true`.
- `main/compare.ts` picks and refuses the two builds and asks the kind's `diff` (200 lines, 1 MB of `data`). It takes
  no turn, so it looks again for both folders when the kind has answered. The window draws the item's view and panels
  twice (`ui/ComparePage.tsx`), as the view `<item>@<from>..<to>`.
- `host.provide` is taken before `activate` returns, and `host.use` answers only for a toolkit in `dependsOn`.
