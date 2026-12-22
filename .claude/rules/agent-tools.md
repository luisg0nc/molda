---
paths:
  - "host/src/main/mcp/**"
  - "host/src/main/sessions/{itemNew,permissions,manager}*.ts"
  - "host/src/main/toolkits/agents*.ts"
  - "host/src/toolkitAgents.test.ts"
  - "host/e2e/{mcp,shelfAsk}.spec.ts"
---

## Items, the scene and marks

- The tools of Claude's that write what is the person's (`item_new`, `item_remove`, `export`, `shelf_put`, `shelf_use`)
  are in the session's `permissions.ask`, and MOLDA answers by the chat's mode (`sessions/itemNew.ts`, `ASKED`): a card
  in "Ask before edits" or a mode it doesn't know, none where edits are allowed, refused in "Plan first". The exception:
  a `shelf_put` over an entry that is there (from a copy of it or with `replaces`) and a `shelf_use` with
  `replace: true` destroy bytes MOLDA cannot give back, so the person is asked in every mode but "Plan first" (the CLI
  asks about a tool in `permissions.ask` in `bypassPermissions` and `auto` too: check 6 of `docs/hand-checks/`), on a
  card that says what is lost and offers no "Allow for this session". Each tool refuses in
  Plan first itself too, for a call that got through without the ask.
- A toolkit's sub-agent is given none of MOLDA's own tools but those that only read (`mcp/readOnly.ts`) and
  `build_wait`. `host/src/toolkitAgents.test.ts` holds the sub-agents here to it; the loader doesn't check it.
