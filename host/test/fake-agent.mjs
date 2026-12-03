// Stands in for the agent's CLI in tests. Takes the arguments MOLDA gives
// Claude Code and behaves just enough like it. A chat is the only way it is run: without `--input-format stream-json`
// (and outside `--version` and `auth status`) it says so and exits 2.
// With FAKE_AGENT_STUBBORN=1 it ignores SIGHUP, SIGTERM and the end of its stdin, like a process that has hung.
//
// Started with `--input-format stream-json` (Claude Code's headless mode, `claude.ts`) it speaks that protocol on stdout and stdin, one JSON object per line, and prints nothing else. It follows
// host/test/fixtures/claude-stream.jsonl:
//   - `control_request` `initialize` is answered with two commands and two models (each with its efforts), `set_model` with `{}` (the
//     model is then the `model` of the next `init`), `apply_flag_settings` of an `effortLevel` with `{}` (then the `effort` of
//     the next `init`; one it does not know is an error, as the CLI's), `interrupt` with `{ still_queued: [<uuids of the prompts waiting>] }`
//     (they are KEPT, as the real CLI does, seen 2026-10-15) and ends the turn in progress: a `user` message
//     `[Request interrupted by user]` and a `result` of `error_during_execution`; the prompts kept then run together,
//     in one turn with one `init` and a hook for each;
//   - a `user` line may carry a `uuid`; for each prompt that has one it emits `command_lifecycle` (`command_uuid`,
//     `state`): `queued` when the prompt comes while a turn is at work, `started` when it begins, `completed` after
//     its turn's `result`;
//   - each `user` message is a prompt, run in turn (prompts that come while one runs wait): it posts
//     `UserPromptSubmit` (`session_id`, `prompt`) to the hook URL of its --settings, if there is one, emits
//     `system`/`init` (with `fake_argv`, its arguments) and, for what the hook answered, a `system`/`hook_response`,
//     runs the script that is the prompt's text, posts `Stop` and emits `result`;
//   - a prompt `/noop` is no turn: an `init` and nothing else;
//   - a prompt `/silent` is taken up with no `init`, no hook and no result: only a `rate_limit_event`;
//   - a prompt `/compact` is what the CLI does for it (claude-stream-asks.jsonl): an `init`, a `compact_boundary`
//     (29,569 -> 3,637 tokens), the replay of its output and a `result` of no turns; no hooks;
//   - a request's `permission_suggestions` are the three kinds the CLI sends (a rule for the settings of the folder,
//     a directory, a mode); its `description` and `blocked_path` are those of the input when it has them;
//   - a tool named in the `permissions.ask` of its --settings is asked for as `ask` does, whichever command ran it, as the
//     CLI does over `--allowedTools`; allowed, a tool of MOLDA's among them is then really called, with the input the
//     answer gave back;
//   - the script is one command per line (a line that is none is `say <line>`):
//       say <text>                a streamed text, then the whole assistant message
//       tool <name> <json input>  a tool_use, PreToolUse/PostToolUse (each with `tool_name`, `tool_use_id` and
//                                 `tool_input`), a tool_result `ran <name>`; for a name that begins `mcp__molda__` MOLDA's
//                                 MCP server is called for real, with the tool use's id in `_meta`, and the tool_result
//                                 holds its `content` as it came (FAKE_AGENT_HIDE_PICTURES=1: each picture of it as the
//                                 CLI's `[Image: source: …]` line alone)
//       ask <name> <json input>   PreToolUse, then a `can_use_tool` control_request (the CLI's order), waits for its
//                                 answer, a tool_result `allowed: <json updatedInput>` (and, when the answer carried
//                                 them, a second line `permissions: <json updatedPermissions>`) with a PostToolUse, or
//                                 `denied: <message>`, an error, with none
//       bash <command>            a `Bash` tool that really runs the command with `sh -c` between its hooks; a
//                                 command that fails is an error result
//                                 (a tool that fails or is denied has no `PostToolUse`, as with the CLI)
//       slow <seconds>            a word every 100 ms for that long
//       rate <percent>            a `rate_limit_event` at that utilization
//       images                    says what pictures came with the prompt: `images: <n> <width>x<height> ...`, the
//                                 size read from each PNG's header, `?` for what is too short to have one (a text, as `say` is)
//       hashes                    says the SHA-256 of the bytes of each picture block of the prompt: `hashes: <n> <hex> ...`
//       refuse-pictures           (as a turn's whole prompt) a turn the CLI refuses for its pictures: a `result` with `is_error` and
//                                 the reason `Could not process image`, and no word of the model's
//       garbage                   a line that is no JSON, and an object of a type nobody knows
//       work <seconds>            a tool (Bash) that takes that long
//       hold <seconds> <command>  a `Bash` tool of that command that takes that long and is never really run
//       argv                      says its own arguments as JSON (a text, as `say` is)
//       picture <name> [nodata]   a tool of another's that answers a picture: a text, the CLI's `[Image: source: …]` line and
//                                 the picture's data (64x48); with `nodata`, no data
//       tools                     asks the app's MCP server for its tools and says their names, as the agent has them:
//                                 `tools: mcp__molda__<name> ...`
//       write <file> <content>    a `Write` tool: `PreToolUse` and `PostToolUse` with `tool_use_id` and `tool_input`
//                                 (`file_path`, absolute, and `content`), and between them the file really written (`file`
//                                 is from the folder it runs in; a `\n` in the content is a new line). What the
//                                 `PostToolUse` is answered with is said as a `system`/`hook_response`
//       edit <file> <old> <new>   an `Edit` tool, the same way: `tool_input` has `file_path` (absolute), `old_string` and
//                                 `new_string`, and between the hooks `old` is replaced by `new` in the file, once (the
//                                 words are bare, or JSON strings when they hold a space: `edit main.txt "W = 2" "W = 3"`)
//                                 (a `PreToolUse` answered with `permissionDecision: deny` writes nothing: the tool's result
//                                 is the reason, an error, as the CLI says it)
//       retry <attempt> [<s>]     a `system`/`api_retry` at that attempt, as the CLI says while the API is retried, then
//                                 nothing for that many seconds (the next thing it says is the API's answer)
//       mode <mode>               a mode the CLI takes by itself: a `system`/`status` with that `permissionMode`, which the
//                                 later `init`s have too
//       deny <name> <json input>  a permission the CLI denied by itself (no ask): it is in the `permission_denials` of the
//                                 turn's `result`, with no tool card
//   - a prompt that comes while a tool runs or an ask waits is FOLDED into the turn at work, as the real CLI does
//     (seen 2026-10-15): after the tool's result the stand-in posts that prompt's `UserPromptSubmit` and runs its script
//     in the same turn, with no `init` of its own and ONE `result` for both. A prompt that comes while text is being
//     said (`slow`) or while the CLI is between commands waits for the turn to end and is a turn of its own;
//   - a `Stop` that is answered with `decision: block` is not the end: the reason is said as a `system`/`hook_response`
//     of the `Stop` and the `Stop` is posted again with `stop_hook_active: true`, as the CLI does, until it is let go;
//   - an `interrupt` while an ask waits sends `control_cancel_request` for it first, then answers the interrupt, as the CLI does;
//   - when stdin ends it posts `SessionEnd` and exits 0; on SIGTERM it exits 0.
// Every `init` has the CLI's account of itself as the recordings have it: `plugins` (MOLDA's, when started with
// `--plugin-dir`), `skills` (the person's own, none of a plugin's), `apiKeySource` `none` and `claude_code_version`
// 2.1.300. With FAKE_AGENT_INIT=<json object> in stream mode its fields replace these, so a case is played:
// `{"plugins":[]}` (MOLDA's plugin did not load), `{"apiKeySource":"user"}`, `{"claude_code_version":"2.2.0"}`,
// `{"mcp_servers":[{"name":"molda","status":"failed"}],"mcp_server_errors":[...]}`, `{"plugin_errors":[...]}`.
// Its requests carry headers as Claude Code's do: `--mcp-config` is a file path or a JSON text, whose `headers` have
// `${VAR}` and `${VAR:-default}` expanded from its environment (one unset with no default is sent as written); an http
// hook's `headers` have `$VAR` and `${VAR}` interpolated only for names in that hook's `allowedEnvVars`, any other
// read as empty. With FAKE_AGENT_NO_EXPAND=1 it sends the MCP headers as written, as a CLI that expands nothing would.
// With FAKE_AGENT_NO_HOOKS=1 it posts no hook at all, as a CLI whose settings keep hooks from reading MOLDA_SESSION (every hook is answered 404).
// With FAKE_AGENT_FAIL=<text> in stream mode it writes <text> to stderr and exits 1 at once, before a line of output
// (a CLI that is too old for a flag, or signed out). With FAKE_AGENT_INIT_ERROR=<text> it answers `initialize` with that error.
// With FAKE_AGENT_AUTH_ERROR=<text> in stream mode its first turn cannot authenticate, as under `--bare` or a login that ran
// out: after the hook and the `init`, an assistant message of the CLI's own (`model` `<synthetic>`) whose text is <text>,
// marked `error: "authentication_failed"` (the Agent SDK's typed field on assistant messages), a `StopFailure` posted
// in place of the `Stop`, and a `result` with `is_error: true` and <text> as its `result`; the prompt's script is not run.
// The turns after it run as ever; with FAKE_AGENT_AUTH_EXIT=1 too it exits 1 after that `result` instead. (The shape is the
// SDK's, not yet seen from a real CLI.)
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

/** The app's name, as host/src/shared/app.ts says it (a test holds the two equal): this file cannot import it. */
const APP = 'molda'
const TOOL_PREFIX = `mcp__${APP}__`
/** The picture the stand-in's `picture` answers with: a PNG of one colour, 64 wide and 48 high. */
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAQ0lEQVR42u3PQQkAAAgEsMtpCEOY3Ap+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQErhbrT3jiiaH6BQAAAABJRU5ErkJggg=='
/** The line the CLI puts by a picture. It names no file there is: nothing may open it. */
const SOURCE_LINE = '[Image: source: /nonexistent/pictures/shot.png]'

const argv = process.argv.slice(2)

// What an app may ask of the CLI before any session, outside tests only; answered here so a test of that
// check can run it: `--version` prints the version as the CLI does, `auth status` its JSON (exit 1 when signed out).
// FAKE_AGENT_VERSION=<version> (`hang`: never answers) and FAKE_AGENT_AUTH=out|hang|garbage|<anything else is signed in>.
if (argv[0] === '--version') {
  if (process.env.FAKE_AGENT_VERSION === 'hang') {
    setInterval(() => {}, 1000)
    await new Promise(() => {})
  } else {
    console.log(`${process.env.FAKE_AGENT_VERSION ?? '2.1.300'} (Claude Code)`)
    process.exit(0)
  }
} else if (argv[0] === 'auth' && argv[1] === 'status') {
  const auth = process.env.FAKE_AGENT_AUTH
  if (auth === 'hang') {
    setInterval(() => {}, 1000)
    await new Promise(() => {})
  } else if (auth === 'garbage') {
    console.log('Something else entirely')
    process.exit(0)
  } else if (auth === 'out') {
    console.log(JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' }))
    process.exit(1)
  } else {
    console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'person@localhost' }))
    process.exit(0)
  }
}
const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
/** The words of a command's rest: bare ones, or JSON strings (which may hold spaces); a `\n` of a bare one is a new line. */
const words = (rest) => (rest.match(/"(?:[^"\\]|\\.)*"|\S+/g) ?? []).map((w) => (w.startsWith('"') ? JSON.parse(w) : w.replaceAll('\\n', '\n')))
/** A flag's JSON, given as a text or as the path of a file that holds it, as the CLI takes `--settings` and `--mcp-config`. */
const jsonOf = (value) => (value === undefined ? {} : JSON.parse(value.trimStart().startsWith('{') ? value : readFileSync(value, 'utf8')))
const settings = jsonOf(after('--settings'))
const conversation = after('--session-id') ?? after('--resume') ?? ''

/** The app's MCP server, its `${VAR}` expanded in `headers` as a `.mcp.json`'s are. */
const appServer = (() => {
  const server = jsonOf(after('--mcp-config')).mcpServers?.[APP]
  if (!server) return undefined
  const expand = (text) => text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (whole, name, fallback) => process.env[name] ?? fallback ?? whole)
  const headers = Object.fromEntries(Object.entries(server.headers ?? {}).map(([key, value]) => [key, process.env.FAKE_AGENT_NO_EXPAND === '1' ? value : expand(value)]))
  return { url: server.url, headers }
})()

/** An http hook's headers: `$VAR` and `${VAR}` interpolated for the names in its `allowedEnvVars`, any other empty. */
function hookHeaders(handler) {
  const allowed = new Set(handler?.allowedEnvVars ?? [])
  const value = (name) => (allowed.has(name) ? (process.env[name] ?? '') : '')
  return Object.fromEntries(Object.entries(handler?.headers ?? {}).map(([key, text]) => [key, text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, braced, bare) => value(braced ?? bare))]))
}

if (process.env.FAKE_AGENT_STUBBORN === '1') process.on('SIGHUP', () => {})

if (after('--input-format') === 'stream-json') {
  await streamMode()
} else {
  process.stderr.write('fake-agent: only the headless mode is played (--input-format stream-json)\n')
  process.exit(2)
}

async function streamMode() {
  if (process.env.FAKE_AGENT_FAIL) {
    process.stderr.write(`${process.env.FAKE_AGENT_FAIL}\n`)
    process.exit(1)
  }
  const out = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
  const stubborn = process.env.FAKE_AGENT_STUBBORN === '1'
  process.on('SIGTERM', () => {
    if (!stubborn) process.exit(0)
  })
  // `--model=<name>` and `--effort=<level>`, as MOLDA passes them: the model is the `model` of every `init`, the effort its `effort`.
  const flag = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
  let model = flag('model') ?? 'fake-model'
  let permissionMode = 'default'
  let effort = flag('effort')
  /** FAKE_AGENT_AUTH_ERROR: what the CLI says when its first turn cannot authenticate; none once said. */
  let unauthenticated = process.env.FAKE_AGENT_AUTH_ERROR || undefined
  /** FAKE_AGENT_INIT: fields of the CLI's own account of itself, put in every `init`. */
  const account = {
    // As the recordings are (2.1.300): the plugins loaded are listed (the app's when it was given a folder), `skills` holds only the person's own.
    plugins: argv.includes('--plugin-dir') ? [{ name: APP, path: after('--plugin-dir'), source: `${APP}@inline` }] : [],
    skills: ['a-skill', 'another-skill'],
    apiKeySource: 'none',
    claude_code_version: '2.1.300',
    ...JSON.parse(process.env.FAKE_AGENT_INIT || '{}')
  }
  let counter = 0
  const next = (prefix) => `${prefix}_${(counter += 1)}`
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  /** The turn in progress: aborted by an interrupt, which wakes whatever it waits for. */
  let turn = null
  /** Prompts waiting for the turn at work: `{ content, uuid }`. */
  const queue = []
  /** After an interrupt the prompts that were queued run together, in one turn with one `init`, as the CLI does. */
  let together = false
  const life = (uuid, state) => {
    if (uuid) out({ type: 'command_lifecycle', command_uuid: uuid, state, uuid: next('uuid'), session_id: conversation })
  }
  const answers = new Map()
  /** The requests an ask waits on, which an interrupt cancels. */
  const pending = new Set()

  const base = { session_id: conversation, parent_tool_use_id: null }
  const message = (content, id = next('msg')) => ({ type: 'assistant', message: { id, type: 'message', role: 'assistant', model, content }, ...base, uuid: next('uuid') })

  const post = async (event, extra = {}) => {
    const handler = settings.hooks?.[event]?.[0]?.hooks?.[0]
    if (!handler?.url || process.env.FAKE_AGENT_NO_HOOKS === '1') return undefined
    const body = { session_id: conversation, cwd: process.cwd(), hook_event_name: event, ...extra }
    const reply = await fetch(handler.url, { method: 'POST', headers: { ...hookHeaders(handler), 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined)
    return reply?.ok ? await reply.json().catch(() => undefined) : undefined
  }

  /** Wait, or until the turn is interrupted. */
  const pause = (ms) => Promise.race([sleep(ms), turn.interrupted])

  /** Said a word at a time, as the CLI streams; `whole` for what nobody reads as it comes, in one piece. */
  async function say(text, { whole = false } = {}) {
    const id = next('msg')
    const event = (e) => out({ type: 'stream_event', event: e, ...base, uuid: next('uuid') })
    event({ type: 'message_start', message: { id, type: 'message', role: 'assistant', model, content: [] } })
    event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    for (const word of whole ? [text] : text.split(/(?<= )/)) {
      if (turn.aborted) return
      event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } })
      await pause(20)
    }
    event({ type: 'content_block_stop', index: 0 })
    event({ type: 'message_stop' })
    out(message([{ type: 'text', text }], id))
  }

  /** What the app's MCP server answers to one request, after the `initialize` every connection begins with. */
  async function asked(method, params) {
    const rpc = async (method, params, id) => {
      const reply = await fetch(appServer.url, { method: 'POST', headers: { ...appServer.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(id ? { id } : {}) }) })
      const text = await reply.text()
      const data = text.startsWith('event:') || text.startsWith('data:') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).at(-1) : text
      return data ? JSON.parse(data) : undefined
    }
    await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fake-agent', version: '1' } }, 1)
    return rpc(method, params, 2)
  }

  async function mcp(name, input, toolUseId) {
    if (!appServer?.url) return { content: [{ type: 'text', text: `no ${APP} MCP server` }], isError: true }
    // With the id of the tool use in `_meta`, as Claude Code 2.1.332 does.
    const answer = await asked('tools/call', { name: name.slice(TOOL_PREFIX.length), arguments: input, _meta: { 'claudecode/toolUseId': toolUseId } })
    return answer?.result ?? { content: [{ type: 'text', text: JSON.stringify(answer?.error ?? answer) }], isError: true }
  }

  /** A tool of another's that answers a picture: the CLI's line that names the file it has it in, and, unless `nodata`, its data. */
  async function picture(name, nodata) {
    turn.foldable = true
    const id = next('toolu')
    out(message([{ type: 'tool_use', id, name, input: {} }]))
    const hooked = { tool_name: name, tool_use_id: id, tool_input: {} }
    await post('PreToolUse', hooked)
    await post('PostToolUse', hooked)
    const content = [{ type: 'text', text: 'took a picture' }, { type: 'text', text: SOURCE_LINE }, ...(nodata ? [] : [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PICTURE } }])]
    out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content, is_error: false }] }, ...base, uuid: next('uuid') })
    turn.foldable = false
    await takeFolded()
  }

  async function tool(name, input, askedFor, holdMs = 0, act) {
    // What the settings have the CLI ask about, it asks about whatever is allowed otherwise.
    const ruled = settings.permissions?.ask?.includes(name) === true
    const asked = askedFor || ruled
    /** The input the tool runs with: what an allowing answer gave back. */
    let ran = input
    // A prompt that comes now is folded into the turn.
    turn.foldable = true
    const id = next('toolu')
    out(message([{ type: 'tool_use', id, name, input }]))
    let content = `ran ${name}`
    let isError = false
    let denied = false
    // As the CLI orders them: the hook comes before any request for permission.
    const hooked = { tool_name: name, tool_use_id: id, tool_input: input }
    await post('PreToolUse', hooked)
    if (asked) {
      const requestId = next('req_perm')
      const wait = new Promise((resolve) => answers.set(requestId, resolve))
      pending.add(requestId)
      out({ type: 'control_request', request_id: requestId, request: { subtype: 'can_use_tool', tool_name: name, input, tool_use_id: id, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: name }], behavior: 'allow', destination: 'localSettings' }, { type: 'addDirectories', directories: [process.cwd()], destination: 'session' }, { type: 'setMode', mode: 'acceptEdits', destination: 'session' }], display_name: name, ...(typeof input?.description === 'string' ? { description: input.description } : {}), ...(typeof input?.blocked_path === 'string' ? { blocked_path: input.blocked_path } : {}) } })
      const response = await Promise.race([wait, turn.interrupted])
      pending.delete(requestId)
      if (turn.aborted) return
      if (response?.behavior === 'allow') {
        ran = response.updatedInput ?? input
        content = `allowed: ${JSON.stringify(response.updatedInput)}${response.updatedPermissions ? `\npermissions: ${JSON.stringify(response.updatedPermissions)}` : ''}`
      } else {
        content = `denied: ${response?.message ?? ''}`
        denied = true
        isError = true
      }
    }
    if (holdMs > 0) await pause(holdMs)
    if (turn.aborted) {
      // As the CLI does for a tool that was running: its result is the rejection, and the interrupt note says "for tool use".
      if (holdMs > 0) {
        out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.", is_error: true }] }, ...base, uuid: next('uuid') })
        turn.forTool = true
      }
      return
    }
    if ((!asked || (ruled && !denied)) && name.startsWith(TOOL_PREFIX)) {
      const result = await mcp(name, ran, id).catch((e) => ({ content: [{ type: 'text', text: e.message }], isError: true }))
      // FAKE_AGENT_HIDE_PICTURES=1: the stream says of a picture only where a file of it is, with no data.
      content = process.env.FAKE_AGENT_HIDE_PICTURES === '1' && Array.isArray(result.content) ? result.content.map((part) => (part.type === 'image' ? { type: 'text', text: SOURCE_LINE } : part)) : result.content
      isError = result.isError === true
    }
    if (act) isError = act() !== 0
    // The CLI posts `PostToolUse` only for a tool that ran and succeeded: its result alone ends the others.
    if (!denied && !isError) await post('PostToolUse', hooked)
    out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content, is_error: isError }] }, ...base, uuid: next('uuid') })
    turn.foldable = false
    await takeFolded()
  }

  /**
   * A tool that changes a file, as the CLI makes one: the hooks name the tool use and its input, and the file is changed
   * between them. `change` does it (it gets the path) and gives the tool's response and the text of its result.
   */
  async function fileTool(name, input, change) {
    turn.foldable = true
    const id = next('toolu')
    out(message([{ type: 'tool_use', id, name, input }]))
    const hooked = { tool_name: name, tool_use_id: id, tool_input: input }
    const asked = await post('PreToolUse', hooked)
    if (asked?.hookSpecificOutput?.permissionDecision === 'deny') {
      // Refused by the hook: the file is not changed, and the tool's result is the reason, as the CLI says it.
      out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: asked.hookSpecificOutput.permissionDecisionReason ?? 'denied', is_error: true }] }, ...base, uuid: next('uuid') })
      turn.foldable = false
      await takeFolded()
      return
    }
    const { response, result, isError } = change(input.file_path)
    const answered = isError ? undefined : await post('PostToolUse', { ...hooked, tool_response: response })
    const context = answered?.hookSpecificOutput?.additionalContext
    if (context) out({ type: 'system', subtype: 'hook_response', hook_event: 'PostToolUse', output: context, ...base, uuid: next('uuid') })
    out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content: result, is_error: isError === true }] }, ...base, uuid: next('uuid') })
    turn.foldable = false
    await takeFolded()
  }

  /** A `Write` of a file. */
  async function write(file, content) {
    const path = resolve(process.cwd(), file)
    await fileTool('Write', { file_path: path, content }, () => {
      writeFileSync(path, content)
      return { response: { type: 'create', filePath: path }, result: `wrote ${path}` }
    })
  }

  /** An `Edit` of a file: `old` is replaced by `new` where the file has it, once. A file without it is the CLI's own error, and nothing is written. */
  async function edit(file, old, replacement) {
    const path = resolve(process.cwd(), file)
    await fileTool('Edit', { file_path: path, old_string: old, new_string: replacement }, () => {
      const text = readFileSync(path, 'utf8')
      if (!text.includes(old)) return { response: {}, result: `String to replace not found in file.\nString: ${old}`, isError: true }
      writeFileSync(path, text.replace(old, () => replacement))
      return { response: { filePath: path, oldString: old, newString: replacement }, result: `The file ${path} has been updated successfully.` }
    })
  }

  /** The prompts that came while a tool ran, taken up now: their hook, then their script, in this turn. */
  async function takeFolded() {
    while (turn.folded.length > 0 && !turn.aborted) {
      const { content, uuid } = turn.folded.shift()
      life(uuid, 'started')
      turn.taken.push(uuid)
      const text = content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n')
      turn.images.push(...content.filter((b) => b?.type === 'image' && typeof b.source?.data === 'string').map((b) => b.source.data))
      const submitted = await post('UserPromptSubmit', { prompt: text })
      const context = submitted?.hookSpecificOutput?.additionalContext
      if (context) out({ type: 'system', subtype: 'hook_response', hook_event: 'UserPromptSubmit', output: context, ...base, uuid: next('uuid') })
      await script(text)
    }
  }

  async function script(text) {
    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
      if (turn.aborted) break
      const space = line.indexOf(' ')
      await run(space < 0 ? line : line.slice(0, space), space < 0 ? '' : line.slice(space + 1))
    }
  }

  async function run(command, rest) {
    if (command === 'tool' || command === 'ask') {
      const space = rest.indexOf(' ')
      const name = space < 0 ? rest : rest.slice(0, space)
      await tool(name, space < 0 ? {} : JSON.parse(rest.slice(space + 1)), command === 'ask')
    } else if (command === 'write') {
      const space = rest.indexOf(' ')
      await write(space < 0 ? rest : rest.slice(0, space), space < 0 ? '' : rest.slice(space + 1).replaceAll('\\n', '\n'))
    } else if (command === 'edit') {
      const [file, old, replacement] = words(rest)
      await edit(file ?? '', old ?? '', replacement ?? '')
    } else if (command === 'bash') {
      await tool('Bash', { command: rest }, false, 0, () => spawnSync('sh', ['-c', rest], { stdio: 'ignore' }).status)
    } else if (command === 'work') {
      await tool('Bash', { command: `sleep ${rest}` }, false, Number(rest) * 1000)
    } else if (command === 'hold') {
      const space = rest.indexOf(' ')
      await tool('Bash', { command: rest.slice(space + 1) }, false, Number(rest.slice(0, space)) * 1000)
    } else if (command === 'slow') {
      const until = Date.now() + Number(rest) * 1000
      const event = (e) => out({ type: 'stream_event', event: e, ...base, uuid: next('uuid') })
      let i = 0
      let words = ''
      event({ type: 'message_start', message: { id: 'msg_slow', type: 'message', role: 'assistant', model, content: [] } })
      event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      while (Date.now() < until && !turn.aborted) {
        const word = `word${(i += 1)} `
        words += word
        event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } })
        await pause(100)
      }
      // An interrupt leaves the block open, as the CLI does: nothing says it ended.
      if (!turn.aborted) {
        event({ type: 'content_block_stop', index: 0 })
        event({ type: 'message_stop' })
        out(message([{ type: 'text', text: words }], 'msg_slow'))
      }
    } else if (command === 'images') {
      const sizes = turn.images.map((data) => {
        const png = Buffer.from(data, 'base64')
        // Only a PNG says its size in a place this reads; `hashes` is for the rest.
        return png.length >= 24 ? `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` : '?'
      })
      await say(`images: ${sizes.length} ${sizes.join(' ')}`.trim())
    } else if (command === 'refuse-pictures') {
      turn.refused = 'Could not process image'
    } else if (command === 'hashes') {
      // The SHA-256 of the bytes of each picture block the prompt carried, which is how a spec holds that what was sent is what is kept.
      const hashes = turn.images.map((data) => createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex'))
      await say(`hashes: ${hashes.length} ${hashes.join(' ')}`.trim())
    } else if (command === 'rate') {
      out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: Math.floor(Date.now() / 1000) + 3600, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: Number(rest) / 100, resetsAt: Math.floor(Date.now() / 1000) + 3600 } } }, ...base, uuid: next('uuid') })
    } else if (command === 'picture') {
      const [name, what] = rest.split(' ')
      await picture(name, what === 'nodata')
    } else if (command === 'tools') {
      const listed = (await asked('tools/list', {}))?.result?.tools ?? []
      // As code: the chat reads its text as markdown, where `__` makes bold.
      await say(`tools: \`${listed.map((t) => TOOL_PREFIX + t.name).join(' ')}\``, { whole: true })
    } else if (command === 'argv') {
      // The whole system prompt is among them: word by word it would take longer than a test waits.
      await say(JSON.stringify(argv), { whole: true })
    } else if (command === 'retry') {
      const [attempt, wait] = rest.split(' ')
      out({ type: 'system', subtype: 'api_retry', attempt: Number(attempt), max_retries: 10, retry_delay_ms: 500, error_status: 529, error: 'overloaded', ...base, uuid: next('uuid') })
      if (wait) await pause(Number(wait) * 1000)
    } else if (command === 'mode') {
      // A mode the CLI changes by itself (a plan approved, a suggestion taken): said in a `status`, as the recordings have it.
      permissionMode = rest
      out({ type: 'system', subtype: 'status', status: null, permissionMode, ...base, uuid: next('uuid') })
    } else if (command === 'deny') {
      const space = rest.indexOf(' ')
      turn.denials.push({ tool_name: space < 0 ? rest : rest.slice(0, space), tool_use_id: next('toolu'), tool_input: space < 0 ? {} : JSON.parse(rest.slice(space + 1)) })
    } else if (command === 'garbage') {
      process.stdout.write('this is not json, a warning the CLI printed\n')
      out({ type: 'from_the_future', something: [1, 2, 3], ...base })
    } else {
      await say(command === 'say' ? rest : `${command} ${rest}`.trim())
    }
  }

  async function prompt(entries) {
    const content = entries.flatMap((e) => e.content)
    const text = entries.map((e) => e.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n')).join('\n')
    const started = Date.now()
    const done = () => entries.forEach((e) => life(e.uuid, 'completed'))
    // A prompt that is no turn (a slash command that only does something): an init, no hooks, no result.
    if (text.trim() === '/noop') {
      out({ type: 'system', subtype: 'init', cwd: process.cwd(), model, permissionMode, tools: [], mcp_servers: [], fake_argv: argv, ...(effort ? { effort } : {}), ...account, ...base, uuid: next('uuid') })
      return done()
    }
    // A command the CLI takes up with no `init`, no hook and no result: it only says something else (a rate limit).
    if (text.trim() === '/silent') {
      out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.1 } } }, ...base, uuid: next('uuid') })
      return done()
    }
    if (text.trim() === '/compact') {
      out({ type: 'system', subtype: 'init', cwd: process.cwd(), model, permissionMode, tools: [], mcp_servers: [{ name: APP, status: 'connected' }], fake_argv: argv, ...(effort ? { effort } : {}), ...account, ...base, uuid: next('uuid') })
      out({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 29569, post_tokens: 3637 }, ...base, uuid: next('uuid') })
      out({ type: 'user', message: { role: 'user', content: '<local-command-stdout>Compacted </local-command-stdout>' }, isReplay: true, ...base, uuid: next('uuid') })
      out({ type: 'result', subtype: 'success', is_error: false, duration_ms: 0, num_turns: 0, stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 }, ...base, uuid: next('uuid') })
      return done()
    }
    let release
    const images = content.filter((b) => b?.type === 'image' && typeof b.source?.data === 'string').map((b) => b.source.data)
    turn = { aborted: false, foldable: false, denials: [], folded: [], taken: entries.map((e) => e.uuid), images, interrupted: new Promise((resolve) => (release = resolve)) }
    turn.interrupt = () => {
      turn.aborted = true
      release()
    }
    // Each prompt has its hook; the turn has one `init`.
    const contexts = []
    for (const entry of entries) {
      const submitted = await post('UserPromptSubmit', { prompt: entry.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') })
      contexts.push(submitted?.hookSpecificOutput?.additionalContext)
    }
    out({ type: 'system', subtype: 'init', cwd: process.cwd(), model, permissionMode, tools: [], mcp_servers: [{ name: APP, status: 'connected' }], fake_argv: argv, ...(effort ? { effort } : {}), ...account, ...base, uuid: next('uuid') })
    for (const context of contexts) if (context) out({ type: 'system', subtype: 'hook_response', hook_event: 'UserPromptSubmit', output: context, ...base, uuid: next('uuid') })
    // A first turn that could not authenticate: the CLI's own message, typed, in place of the model's; `StopFailure` in place of `Stop`.
    if (unauthenticated !== undefined) {
      const said = unauthenticated
      unauthenticated = undefined
      out({ type: 'assistant', message: { id: next('msg'), type: 'message', role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: said }] }, error: 'authentication_failed', ...base, uuid: next('uuid') })
      await post('StopFailure', { error: 'authentication_failed', last_assistant_message: said })
      out({ type: 'result', subtype: 'success', is_error: true, result: said, duration_ms: Date.now() - started, duration_api_ms: 0, num_turns: 1, stop_reason: 'stop_sequence', total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [], ...base, uuid: next('uuid') })
      for (const uuid of turn.taken) life(uuid, 'completed')
      turn = null
      // As a CLI might that gives up on a login it cannot use.
      if (process.env.FAKE_AGENT_AUTH_EXIT === '1') process.exit(1)
      return
    }
    await script(text)
    await takeFolded()
    const stopped = turn.aborted
    if (stopped) out({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: turn.forTool ? '[Request interrupted by user for tool use]' : '[Request interrupted by user]' }] }, ...base, uuid: next('uuid') })
    else {
      // A Stop held back is not the end: the CLI goes on with the reason, and the turn ends with the next Stop.
      let stop = await post('Stop')
      for (let held = 0; stop?.decision === 'block' && held < 8; held += 1) {
        out({ type: 'system', subtype: 'hook_response', hook_event: 'Stop', output: stop.reason, ...base, uuid: next('uuid') })
        stop = await post('Stop', { stop_hook_active: true })
      }
    }
    if (turn.refused) out({ type: 'result', subtype: 'success', is_error: true, result: turn.refused, duration_ms: Date.now() - started, duration_api_ms: 0, num_turns: 1, stop_reason: 'stop_sequence', total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [], ...base, uuid: next('uuid') })
    else out({ type: 'result', subtype: stopped ? 'error_during_execution' : 'success', is_error: stopped, duration_ms: Date.now() - started, duration_api_ms: 1, num_turns: 1, stop_reason: stopped ? 'tool_use' : 'end_turn', total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, permission_denials: turn.denials, ...base, uuid: next('uuid') })
    for (const uuid of turn.taken) life(uuid, 'completed')
    turn = null
  }

  let draining = false
  async function drain() {
    if (draining) return
    draining = true
    while (queue.length > 0) {
      const entries = together ? queue.splice(0) : [queue.shift()]
      together = false
      for (const entry of entries) life(entry.uuid, 'started')
      await prompt(entries)
    }
    draining = false
  }

  function control(request_id, request) {
    const reply = (response) => out({ type: 'control_response', response: { subtype: 'success', request_id, response } })
    if (request?.subtype === 'initialize' && process.env.FAKE_AGENT_INIT_ERROR) {
      out({ type: 'control_response', response: { subtype: 'error', request_id, error: process.env.FAKE_AGENT_INIT_ERROR } })
    } else if (request?.subtype === 'initialize') {
      reply({
        commands: [{ name: 'compact', description: 'Compact the conversation', argumentHint: '' }, { name: 'clear', description: 'Clear', argumentHint: '' }],
        models: [
          { value: 'default', displayName: 'Default', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
          { value: 'haiku', displayName: 'Haiku', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high'] }
        ]
      })
    } else if (request?.subtype === 'set_permission_mode') {
      // As the CLI does: a mode it does not know is refused; one taken is the `permissionMode` of the next `init`.
      if (!['default', 'acceptEdits', 'plan', 'bypassPermissions', 'auto'].includes(request.mode)) out({ type: 'control_response', response: { subtype: 'error', request_id, error: 'set_permission_mode: unknown mode' } })
      else {
        permissionMode = request.mode
        reply({ mode: request.mode })
      }
    } else if (request?.subtype === 'set_model') {
      model = request.model
      reply({})
    } else if (request?.subtype === 'apply_flag_settings' && 'effortLevel' in (request.settings ?? {})) {
      // As the CLI does: an effort it does not know is refused, and nothing changes.
      const level = request.settings.effortLevel
      if (!['low', 'medium', 'high', 'xhigh', 'max'].includes(level)) out({ type: 'control_response', response: { subtype: 'error', request_id, error: 'apply_flag_settings: unrecognized effortLevel' } })
      else {
        effort = level
        reply({})
      }
    } else if (request?.subtype === 'interrupt') {
      // What was queued behind the turn is not dropped, as the CLI does: it runs after the interrupted turn, together.
      if (turn) queue.push(...turn.folded.splice(0))
      together = queue.length > 0
      // What the CLI had asked is given up first.
      for (const id of pending) out({ type: 'control_cancel_request', request_id: id })
      pending.clear()
      reply({ still_queued: queue.map((e) => e.uuid).filter(Boolean) })
      turn?.interrupt()
    } else {
      out({ type: 'control_response', response: { subtype: 'error', request_id, error: `unknown request ${request?.subtype}` } })
    }
  }

  const input = createInterface({ input: process.stdin })
  input.on('line', (line) => {
    let m
    try {
      m = JSON.parse(line)
    } catch {
      return
    }
    if (m.type === 'control_request') control(m.request_id, m.request)
    else if (m.type === 'control_response') answers.get(m.response?.request_id)?.(m.response?.response)
    else if (m.type === 'user') {
      const content = Array.isArray(m.message?.content) ? m.message.content : [{ type: 'text', text: String(m.message?.content ?? '') }]
      const uuid = typeof m.uuid === 'string' ? m.uuid : undefined
      // One that comes while a turn is at work is queued, and the CLI says so.
      if (draining || turn) life(uuid, 'queued')
      // Not a command of the CLI's own, which is never folded.
      if (turn?.foldable && !content.some((b) => b?.type === 'text' && b.text.trim().startsWith('/'))) return void turn.folded.push({ content, uuid })
      queue.push({ content, uuid })
      void drain()
    }
  })
  input.on('close', async () => {
    await post('SessionEnd')
    if (stubborn) setInterval(() => {}, 1000)
    else process.exit(0)
  })
  await new Promise(() => {})
}
