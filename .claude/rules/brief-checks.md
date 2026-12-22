---
paths:
  - "host/src/main/brief/{checks,questions,promptLine,store}*.ts"
  - "host/src/main/mcp/briefTools*.ts"
  - "host/src/shared/{linkChecks,brief}*.ts"
  - "host/src/renderer/ui/QuestionCard*.tsx"
  - "host/src/renderer/ui/chat/Ask*.tsx"
  - "host/src/renderer/ui/brief/{Answers,Waiting}*.tsx"
  - "host/e2e/{brief,briefBridge,milestone6}.spec.ts"
---

## The brief

**Checks** (`brief/checks.ts`). A link's check (`lines-up`, `fits-inside`, `clearance`) is the host's, pure
(`shared/linkChecks.ts`), from the features each kind says of a ref, moved by the item's frame. An item's is the one its
toolkit registered. The host picks the build each reads: the item's newest good one. They run once the builds have been
looked at after a project opens, after a good build of an item a check reads, after any change of `molda.json` (a link,
a place, a switch), when a kind places an item with another than before (`placedWithChanged`; those two are how a change
of an item's standing frame reaches a toolkit's check), when toolkits load or unload, when an entry's check is added or
edited, at `host.brief.checkAgain`, and for `brief_check`. Not at a change of the brief itself, which a verdict is: a check whose
words change each time would run for ever. Whatever stands in the way (an item gone, not placed or with no good build,
a toolkit off, missing, slow or throwing) is `unchecked`, in words, never `failing`, with the last other verdict kept
as `last`. From a project's close until it is opened again the checker starts nothing for it (`Checker.close` and
`open`), since a build may still end while it closes. The switches are `molda.json`'s, not what a session was given. A failing check never holds a turn: it is
said in the prompt's line and nowhere in a Stop. An entry brought over with a folder whose check names something of
one build gets no `of` but `unnamed`, and is not run until its check is set again, the same one too.

**Questions** (`brief/questions.ts`). Each question of an `AskUserQuestion` becomes an entry, on the item or link whose
id and a colon begin its text (or that its header names), else on the project. The chat's card and the lists answer the
same question. Which entries belong to a live ask is held in memory only. The CLI is answered once, when every question
of the ask has an answer; until then the card shows a list's answer as chosen. An ask that is cancelled leaves its
questions open. An answer the agent did not get with its tool's result is in the next prompt. The Projects room
answers a question of a project that is not open (`answerElsewhere`). One the brief cannot hold, such as an option over
80 characters, stays on the card only.

**The prompt's line** (`brief/promptLine.ts`), after the marks': the new answers, the person's new entries, the open
questions, the failing checks and the counts, at most 900 characters. Texts are cut before fewer are named, and no id
or ref is cut. `Failing:` leaves off the word a verdict's own words begin with. A line that is only the counts is said
once in a session.

| What | Limit |
|---|---|
| Entries in a project (`MOST_ENTRIES`) | 2000 |
| An entry's text (`MAX_ENTRY_TEXT`) | 2000 characters |
| Claude's earlier words kept (`MAX_WAS`) | 6 |
| `brief.json` read or written (`MAX_BRIEF_BYTES`) | 16 MiB |
| A reference file (`MAX_REFERENCE_BYTES`), all of one drop | 64 MiB, 256 MiB |
| A reference file the window warns of before the yes (`REFERENCE_WARN_BYTES`) | 10 MiB |
| Links in a project (`MOST_LINKS`) | 100 |
| A question's options | 2 to 6, each 1 to 80 characters |
| Features of a ref | 16 |
| Checks of one project worked out at once (`CHECKS_AT_ONCE`) | 4 |
| The brief's line in a prompt (`BRIEF_LINE_LIMIT`) | 900 characters, beside the host's 2000 and inside 6000 |
| Of one kind in "Applies here" | 50, then "N more" |

Their timeouts are in `docs/toolkits.md`, under "Timeouts".
