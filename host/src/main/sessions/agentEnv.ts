import { envName, SIBLING_PREFIXES } from '../../shared/app'

/**
 * What a session gives its agent (`Sessions.start`). MOLDA started from inside one of its own sessions has an outer
 * MOLDA's: its token would reach whatever MOLDA starts, and a model that prints its environment would have it logged
 * where the inner MOLDA's `redact` does not know it. The same goes for a sibling app's session that started MOLDA.
 */
const SESSION_VARIABLES = new Set([
  ...['SESSION', 'PROJECT_ID', 'SESSION_ID'].map(envName),
  ...SIBLING_PREFIXES.flatMap((prefix) => ['SESSION', 'PROJECT_ID', 'OBJECT', 'SESSION_ID'].map((name) => `${prefix}${name}`))
])

/** MOLDA's own switches, which main and its tests read (listed at the top of `main/index.ts`): they mean nothing to the agent, or mislead what it starts. */
const OWN_VARIABLES = new Set([...['TEST', 'TEST_PROFILE', 'TEST_SIZE', 'TEST_PARENT', 'TEST_FILE', 'TEST_SHELF', 'TEST_LOGIN_PATH', 'AGENT_CMD', 'CONFIG', 'PROJECT', 'TOOLKITS', 'DEBUG'].map(envName), ...SESSION_VARIABLES])

/**
 * What a Claude Code session exports to the processes it starts. Only these:
 * other CLAUDE_CODE_* variables (CLAUDE_CODE_USE_BEDROCK, CLAUDE_CODE_OAUTH_TOKEN, ...)
 * are settings a person makes on purpose, and the agent must get them.
 */
const PARENT_SESSION_VARIABLES = new Set([
  'CLAUDECODE',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_EFFORT',
  'CLAUDE_PID'
])

/** What an AppImage's runtime sets for the app it starts. */
const APPIMAGE_VARIABLES = ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']
/** The lists its `AppRun` puts the mount's folders into. */
const APPIMAGE_LISTS = ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']

/**
 * What MOLDA's own AppImage added is for MOLDA's window alone: claude and what it starts, and the tools it runs are the
 * person's, and would load the mount's old libraries. An empty entry goes too: AppRun leaves one where the list was
 * empty, and the loader reads it as the current folder. An AppImage is Linux's: elsewhere these are the person's.
 */
function withoutAppImage(env: Record<string, string>, platform: NodeJS.Platform): Record<string, string> {
  const mount = env.APPDIR
  if (platform !== 'linux' || !mount || mount === '/') return env
  const out = { ...env }
  for (const name of APPIMAGE_VARIABLES) delete out[name]
  for (const name of APPIMAGE_LISTS) {
    if (out[name] === undefined) continue
    const kept = out[name].split(':').filter((dir) => dir !== '' && dir !== mount && !dir.startsWith(`${mount}/`))
    if (kept.length) out[name] = kept.join(':')
    else delete out[name]
  }
  return out
}

/**
 * The environment every process MOLDA starts inherits (through `agentEnv`, the agent): MOLDA's, without what a session
 * of an outer MOLDA gave it, or its AppImage. MOLDA's switches stay for all but the agent.
 */
export function withoutSession(env: Record<string, string | undefined>, platform: NodeJS.Platform = process.platform): Record<string, string> {
  return withoutAppImage(Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && !SESSION_VARIABLES.has(entry[0]))), platform)
}

/**
 * The environment an agent inherits: MOLDA's, without MOLDA's own switches and
 * without the marks of a Claude Code session. MOLDA may have been started from
 * inside one, and the agent would then take itself for a child of that session.
 */
export function agentEnv(env: Record<string, string | undefined>, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const kept = (name: string): boolean => !OWN_VARIABLES.has(name) && !PARENT_SESSION_VARIABLES.has(name)
  return Object.fromEntries(Object.entries(withoutSession(env, platform)).filter(([name]) => kept(name)))
}
