---
paths:
  - "host/src/main/sessions/{models,choice,manager}*.ts"
  - "host/src/main/configStore*.ts"
  - "host/src/shared/{chatWidth,columns}*.ts"
  - "host/src/renderer/state/{chat,chatWidth,columns}*.ts"
  - "host/src/renderer/ui/chat/{AgentMark,ChatPane,EffortMenu,ModelMenu,StartChat,StartChoice}*.tsx"
  - "host/src/renderer/ui/{chatMoved,chatResize,columnResize,ItemPage}*"
  - "host/e2e/{chatChoice,chatWidth,itemColumns}.spec.ts"
---

## The chat column

- A new chat and a resume start on the model and effort last chosen: `agentModel` and `agentEffort` in `config.json`,
  this computer's and never a project's, absent while the person's own default stands (MOLDA then passes no `--model`
  or `--effort`). They are written when the person chooses in the chat's menus (`chat:setModel`, `chat:setEffort`, once
  the CLI took it) and in the two menus of the start screens (`ui/chat/StartChoice.tsx`, in `StartChat` and in
  "What are you making?"; `chat:choice`, `chat:setChoice`), which offer the kept model list (`models.json`). Whoever
  saves the config keeps these keys. `Sessions` reads them at each start (`kept`) and `startChoice`
  (`sessions/models.ts`) passes over a model the list no longer has, or an effort its model does not take, with a quiet
  note in the chat and never an error; what a start names itself wins.
- Its width is this computer's: `chatWidth` in `config.json`, absent while it is the default. `shared/chatWidth.ts` has
  the default (330 in a window of 1340 or less, 372 above), the least (300) and the greatest (720, and never so much
  that the open page has under 640). What is drawn is held to the window each time; what is kept is not changed by a
  narrow window. Whoever saves the config keeps the keys it does not set.
- The handle (`ui/chatResize.tsx`, on `ui/columnResize.tsx`) draws a drag once a frame. A move of the chat with the window as it was dispatches
  the window's `resize` event (`ui/chatMoved.ts`).
- An item page's own columns and its strip of builds are this computer's too (`shared/columns.ts`): `panelsWidth`,
  `foldedPanels`, `applies` and `openStrips` ("Builds") in `config.json`, each absent while it is the app's. The panels
  have a handle like the chat's, from 180 px
  to 480 and never so wide that the view has under 360; the one width is the Assembly's column's too, where there is no
  "Applies here" to leave room for; Compare's columns have none. A press on a panel's name folds it
  for every item of its kind (`<toolkit>/<kind>/<panel>`, the newest 200); it stays mounted and is told nothing.
  "Applies here" is a rail where the page has `FOLD_ROOM` or less beside the chat, unless the person pressed it the other
  way; a press that asks for what the room would do keeps nothing, so the room decides again.
- The head of the chat is drawn by `ui/chat/AgentMark.tsx`, which alone uses `assets/claude-code-mark.svg`
  (Anthropic's, `NOTICE`). With `MOLDA_AGENT_CMD` set it is the words, so under test a spec sets it to `''` to see the
  mark; no session starts then.
