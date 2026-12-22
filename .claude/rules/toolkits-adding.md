---
paths:
  - "host/src/main/toolkits/{install,download,archive,unpack,room,locate}*"
  - "host/src/renderer/ui/{AddToolkit,ToolkitsRoom}*.tsx"
  - "host/e2e/{toolkitArchive,toolkits}.spec.ts"
---

## Toolkits in the host

**Adding** (`install.ts`, `addFrom`). From a folder, an archive's file or an archive's https address. It is staged
first, in `<userData>/toolkits/.adding-*`: a folder's plain files and folders are copied, without `.git`,
`node_modules` and Finder's files (`isFinderFile`; a link that stays inside is left out), and an archive is unpacked there (`unpack`), a download going
to `<cache>/downloads/<random>.tgz` first and deleted once unpacked. The person is then asked, in the window's own
dialog, about what was staged: where it came from (an address without its query, fragment, name or password), an
archive's SHA-256, which is of the bytes unpacked, the version it replaces, and what a yes would do to what runs, which
is `Loader.foresee`'s answer, by `chooseOne` (`room.ts`): `stops`, the copy running now that would be stopped (the one
replaced, or one the new one goes ahead of), and `behind`, the copy chosen over one that would be kept and not run. The
window says nothing is stopped without `stops`. A download is told to the window as `toolkits:download` (at most each
250 ms, then that it is over, which is after its unpacking and before the question) and can be cancelled by its number
until then: the add answers null, with no problem said, and the window is free for the next at once. On the yes it is renamed to
`toolkits/<id>/`, so a toolkit is whole or not there; the rule is read from disk again first, and a change since the
question refuses. Refused, with nothing added: a manifest with problems; for a folder, a link that leads out and more
than 200 MB (`MAX_TOOLKIT_BYTES`); for an archive, what `unpack` refuses and a top folder that is not the manifest's
id; an added copy of the id of the same version or a higher one; a folder `toolkits/<id>` that is no copy of the id. A
built-in toolkit of the id is no refusal (`chooseOne`). A lower added copy is replaced (the one at `toolkits/<id>`,
else the highest): it is renamed to `.gone-*`, the new one renamed in, the old one deleted, and a failed second rename
undoes the first (where that fails too, the first error is thrown, with the second as its cause). All of that is one
turn of the loader (`Loader.replace`), so no other copy of the id starts in between. No refusal says the picked path or
the address. A start of MOLDA removes `.adding-*` and the downloads left by a run that was cut short (`sweep`), and
renames a `.gone-*` back to `toolkits/<id>` where nothing is there. One it cannot put back stays, with a notice; a
`.gone-*` is never deleted at a start. The toolkits are looked for once that is done (`desk.swept`). Removing, which the room asks
the person's yes for, deletes `<userData>/toolkits/<folder>` and keeps its environment, its cache and every project's files; a built-in one is not
removed.
`toolkits:addFrom` (a source the window names) is heard only under test: specs use `window.__moldaTest.addToolkit`.
Outside a test the window names no path: `toolkits:add` takes an address, else main's dialog gives the folder or file.
