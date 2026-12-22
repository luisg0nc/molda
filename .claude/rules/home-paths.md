---
paths:
  - "host/src/renderer/{main,homePaths.test}.tsx"
  - "host/src/shared/homePath*.ts"
  - "host/src/renderer/state/home*.ts"
  - "host/src/renderer/ui/**"
  - "host/e2e/homePaths.spec.ts"
---

## Paths the window shows

A path under the person's home is shown with `~` (`shared/homePath.ts`). The window gets the home before it first draws
(`ready.homes`, `renderer/main.tsx`) and shows a path through `shownAt`, and main's words that may name one through
`shownWords` (`renderer/state/home.ts`; `reason` does it for every refusal). A new place that shows either goes the same
way (`renderer/homePaths.test.tsx`). What is asked about, opened or copied stays whole, the commands of a notice too, as
does what the agent, a tool or an engine printed.
