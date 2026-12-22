---
paths:
  - "host/src/main/protocols*.ts"
  - "host/src/main/toolkits/icon*.ts"
  - "host/src/renderer/index.html"
  - "host/src/renderer/ui/ToolkitLogo*.tsx"
  - "host/e2e/{protocols,toolkitLogos}.spec.ts"
---

## The window's two protocols

`host/src/main/protocols.ts` owns them. `molda-toolkit://<toolkit id>/<path>` is a file of a loaded toolkit's folder,
which its UI module is imported from. `molda-project://<project id>/<path>` is a file under the open project's
`.molda/`. Both answer GET only, and 404 with no reason for all else: a `..`, a link that leads out of the root, what
is not a regular file, an unknown id, a project that is not open, a file over 256 MB. The window's policy
(`renderer/index.html`) loads scripts only from itself and `molda-toolkit://`.

Of a toolkit that is not loaded (failed, blocked, or the one the person is asked about adding, which `room.ts` holds
while the question is open), `molda-toolkit://` serves only the files `toolkits/icon.ts` took as its icon, each looked
at again as it is served. A bad icon is a warning (`parseManifest`'s `warnings`, `ToolkitState.manifestWarnings`), never a
problem. The window draws a logo only through `renderer/ui/ToolkitLogo.tsx`: an `<img>`, never inlined, with the
toolkit's name beside it or as its accessible name, and never tinted or dimmed. It is identity, not state, and the
yellow-only rule does not cover it.
