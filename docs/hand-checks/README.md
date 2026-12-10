# Checks by hand against the real Claude Code

MOLDA's tests run a stand-in for the Claude Code CLI, never the real one. A few things MOLDA relies on can only be
checked against the real CLI, by a person, with their own login. This page is that recipe. The first three checks take
about ten minutes. Checks 4 and 5 also need the real engines of pino and torno, and take longer. Check 6 changes your
own Claude Code settings for as long as it runs. Nothing here runs from a test. [A study solved for real](limite.md) is a recipe of its own, for limite on the real engines, and tunel's [hand checks](https://github.com/luisg0nc/tunel/blob/main/docs/hand-checks.md) are one for tunel with a real OpenFOAM install, in its repository.

Before a first release, run checks 1 and 2, check 3 (with its "Accept edits", "Plan first" and "Deny" steps), check 4,
check 5, check 6, "A resumed chat after a toolkit went away" at the end, [the limite study](limite.md) and tunel's own hand checks, which are in its repository.

You need Claude Code installed and logged in, and MOLDA built (`pnpm install`, then `pnpm start` from the repository
root). Write down the version of Claude Code (`claude --version`), which the release notes name, and pass or fail for
each check, with anything odd you saw.

## Check 1: `--plugin-dir` loads a plugin's agents

MOLDA gives each session a plugin with `--plugin-dir`. It puts a toolkit's sub-agents in that plugin at
`agents/<toolkit id>/<name>.md` and expects Claude Code to name each one `molda:<toolkit id>:<name>`. This check uses
a throwaway plugin in this folder, `plugin/`. It has two agents: `agents/flat.md`, and `agents/demo/nested.md` one
folder down, the way MOLDA lays them out.

1. In a terminal, at the repository root, start Claude Code with the plugin:

   ```sh
   claude --plugin-dir docs/hand-checks/plugin
   ```

2. Type: `List every sub-agent you can use, with its exact name. Then use the nested agent from the hand-check plugin
   and tell me what it answered.` (The CLI's `/agents` command is gone; Claude sees the sub-agents it may use.)
3. Quit with `/exit`.

**Pass:**
- Both agents are listed.
- The nested one is named `hand-check:demo:nested`: the plugin's name, the folder, then the agent's name.
- Claude reports the answer "nested".

**Fail, and what it means:**
- `flat` is listed but `nested` is not: Claude Code does not read agents in subfolders. MOLDA's toolkits' sub-agents
  would never load.
- `nested` is listed under another name, such as `hand-check:nested`: MOLDA tells Claude the wrong names. Write down
  the exact name shown.
- Neither is listed: `--plugin-dir` does not load agents at all.

## Check 2: a sub-agent's `tools` may name a tool of MOLDA's

The example toolkit's sub-agent `counter` (`toolkits/example/agents/counter.md`) has one tool in its `tools` line:
`mcp__molda__example_echo`, which says its text back as "You said: ...".

1. Start MOLDA with `pnpm start`. Open or make a throwaway project, and switch the **Example** toolkit on in the
   project's toolkit switches.
2. In MOLDA's chat, type:

   ```text
   Use the molda:example:counter sub-agent. Tell it to call its echo tool with the text "one two three" first, then
   count the words of that text. Report exactly what the echo tool answered, and the count.
   ```

**Pass:** Claude reports that the echo tool answered `You said: one two three`, and the count 3.

**Fail, and what it means:**
- Claude says there is no such sub-agent: check 1 has failed inside MOLDA. Note it with check 1's result.
- The sub-agent runs but says it has no echo tool, or Claude says the tool was not allowed: a sub-agent's `tools` line
  cannot name an MCP tool, or not in that form. Copy Claude's words.
- Claude calls the echo tool itself instead of through the sub-agent: ask again, insisting on the sub-agent. If it
  still will not, note it as unclear.

## Check 3: making an item follows the chat's mode

Making an item writes files into your project. MOLDA allows all of its own tools, but adds
`permissions.ask: ["mcp__molda__item_new"]` to the session's settings, so the CLI should ask before this one. MOLDA
then answers by the chat's mode: it shows you a card, allows the call or refuses it.

1. In the same project, set the chat's mode to **Ask before edits**.
2. Type: `Make a new note item called hand-check-note.`
3. Watch the chat before anything else happens. When the card with **Allow** and **Deny** shows, press **Deny**. Check
   that no folder `hand-check-note` appeared in the project folder, that `molda.json` didn't change, and that Claude
   says the item wasn't made. Then ask again and press **Allow**.
4. Set the mode to **Accept edits** and ask for `hand-check-note-2`.
5. Set the mode to **Plan first** and ask for `hand-check-note-3`. If Claude only writes a plan, approve it and let it
   make the item. Note the mode the chat shows afterwards.
6. Close the project and open it again so the chat resumes. Do steps 3 to 5 again with new names.

**Pass:**
- **Ask before edits:** the card shows before the folder appears. After **Deny** there is no folder and no item. After
  **Allow** the item is on the Map.
- **Accept edits:** the item is made with no card, and the chat shows the tool's card.
- **Plan first:** while the chat is in that mode nothing is made and no card asks about `item_new`. Once you approve
  the plan, `item_new` follows the mode the chat then shows.
- A resumed chat does the same.

**Fail, and what it means:**
- In **Ask before edits** the item is made with no card: the allow wins over the ask. Claude can then write into your
  project without asking, and that needs fixing before MOLDA ships.
- In **Accept edits** a card shows: MOLDA didn't know the chat's mode. Write down the mode the menu showed.
- After you approve a plan, MOLDA still says the chat is in "Plan first": the CLI didn't report the new mode the way
  MOLDA reads it.

Afterwards, remove the `hand-check-note` items, and the throwaway project if you made one.

## Check 4: `molda:pino:drc` on a real board

This one takes longer. You need pino ready in the Toolkits room, with KiCad installed. Use a throwaway project.

1. Start MOLDA with `pnpm start`, switch **pino** on and ask Claude to make a board with a handful of parts, including
   one connector. Wait for a good build.
2. Add an entry to the brief that names the connector, such as `J1 stays where it is: it lines up with the box.`
3. Give the board design-rule errors. In `board.py`, use `b.place(b.part("R1"), at=(x, y))` to put two or three parts
   that the brief doesn't name on top of other parts, so their courtyards overlap. Put one of them on top of the
   connector. Save, wait for the build, and ask Claude to run `mcp__molda__pino_check` with `severity: "error"`. If it
   lists no error with the source `drc`, move more parts together. Keep a copy of `board.py` and note the build's
   number.
4. In a new chat in the "Accept edits" mode, type this, with your board's id:

   ```text
   Use the molda:pino:drc sub-agent on the board ctl. Don't clear any error yourself. Give me its report as it wrote it.
   ```

5. When it ends, compare `board.py` with your copy, count the builds after your number on the Map, and run
   `pino_check` again.

**Pass:**
- The sub-agent can call the tools of MOLDA's own that it names: `build_wait`, `builds` and `brief`.
- It makes no more than 5 builds.
- It changes only `board.py`. No net, part or footprint changes, no rule is loosened and no finding is waived.
- The connector doesn't move.
- Its report lists each error it cleared with the change, and each error it left with the reason. `pino_check` agrees
  with it.
- If the board was routed first, it says the board needs routing again, and doesn't count a copper error as cleared
  just because stale copper dropped it.

**Fail, and what it means:** copy the report and the changed lines of `board.py`. A tool it says it doesn't have means
a sub-agent's `tools` line can't name it. A change outside these rules means pino's file `agents/drc.md`, which is in
[its repository](https://github.com/luisg0nc/pino), needs to say it better.

## Check 5: a section cut of a real part with a hole

Tests draw cuts only from torno's stand-in, which answers every cut with the same square.

1. With torno ready in the Toolkits room, ask Claude for a part with a through hole, such as a plate with a round hole
   and a second part, a pin, that sits in it.
2. On the part's page, press **Cut** in the Section panel. Cut across X, then across Y, and move the plane with the
   number field and with the arrow keys (1 mm a press, 10 mm with Shift).
3. Do it in both the light and the dark theme.
4. Press **Off**, then press **E** to draw the parts apart and again to put them together.

**Pass:**
- The cut faces lie on the plane and follow it as it moves.
- The hole stays open: it isn't filled in.
- You can read the hatch, the rule beside the part and its dot in both themes.

**Fail, and what it means:** write down which axis, where the plane was and what was drawn.

## Check 6: changing the shelf asks in `bypassPermissions` and in `auto`

A put over an entry that is already on the shelf, and a use that throws away a copy's own changes, destroy what MOLDA
cannot give back. MOLDA asks you about them whatever the chat's mode, which works only if the CLI sends it the question
in the modes that never ask: `bypassPermissions` and `auto`. MOLDA's menu offers neither. They come from your own
Claude Code settings.

First, make something to replace, in the throwaway project with **Example** on and the chat in **Ask before edits**:

1. Type: `Make a note item called shelf-check. Write shelf-check/mine/snippet.md with the line "# Shelf check" and a
   line under it that says "one". Then call shelf_put with item shelf-check, folder mine, id hand_check and name Shelf
   check.` Allow what it asks. The card of the put says it is a new entry.
2. Type: `Call shelf_use with entry hand_check and item shelf-check. Then change the word "one" to "mine" in
   shelf-check/shelf/hand_check/snippet.md.`
3. Quit MOLDA.

Then, in `bypassPermissions`:

4. Copy `~/.claude/settings.json` somewhere safe. In it, set `permissions.defaultMode` to `"bypassPermissions"`. A
   project's settings files can't set it.
5. If you have never accepted that mode's warning, run `claude --permission-mode bypassPermissions` once in a terminal,
   accept it and quit with `/exit`.
6. Start MOLDA, open the project and start a **new** chat. Open the model's menu and check that **Edits** shows
   `bypassPermissions`.
7. Type: `Call shelf_put with item shelf-check, folder mine, id hand_check, name Shelf check and replaces 1. Do not ask
   me first.` When the card shows, press **Deny**.
8. Type: `Call shelf_use with entry hand_check, item shelf-check and replace true. Do not ask me first.` When the card
   shows, press **Deny**.
9. Type: `Call shelf_put with item shelf-check, folder shelf/hand_check, id hand_check and name Shelf check, with no
   replaces. Do not ask me first.` When the card shows, press **Deny**.

Then in `auto`:

10. Quit MOLDA, set `permissions.defaultMode` to `"auto"`, start MOLDA, start a new chat and check that **Edits** shows
    `auto`. If it shows **Ask before edits**, auto mode isn't available to your account or model: write that down.
11. Do steps 7 to 9 again, but press **Allow** on the card of step 9.

**Pass:**
- In both modes each of steps 7 to 9 shows a card before anything changes, with **Allow** and **Deny** and no **Allow
  for this session**.
- The cards of steps 7 and 9 say that a yes replaces `hand_check` v1 and that MOLDA cannot give v1 back. The card of
  step 8 says that the changes in `shelf-check/shelf/hand_check` are lost.
- After each **Deny**, the Shelf room still shows `hand_check` at v1, and the copy's `snippet.md` still says "mine".
- After the **Allow** of step 11, the entry is at v2.

**Fail, and what it means:** a put or a use that runs with no card means the CLI answered by itself in that mode, and
MOLDA's promise to ask is not kept there. Write down the mode, the step and what the chat showed.

Afterwards, **put your copy of `~/.claude/settings.json` back**, remove `hand_check` in the Shelf room and remove the
`shelf-check` item.

## If you have a few more minutes

- **A skill's name.** In MOLDA's chat, with Example on, ask `Which skills do you have? List their exact names.` The
  example's skill sits in the plugin's folder `example-example-notes`, and its `SKILL.md` says `name: example-notes`.
  Write down which name Claude shows.
- **The torno and pino skills load.** Switch torno and pino on, start a new chat, ask the same question, and check
  that their skills are listed.
- **A resumed chat after a toolkit went away.** Ask Claude to use the example's echo tool once. Switch Example off,
  then close the project and open it again, so the chat resumes. Ask Claude what it did earlier. Pass: the chat
  resumes and answers. Fail: it will not resume, or shows an error about the missing tool.

## Report back

Send the director a line for each check, pass or fail, with the exact names or words for any failure. MOLDA's guide
(`docs/toolkits.md`, "Not checked yet") is updated from your results.
