// Every name that is the app's own comes from here and nowhere else.
// A file that cannot import this one (scripts/molda, test/fake-agent.mjs) holds the name in one variable, and a test
// holds that variable equal to APP.name.

export const APP = {
  name: 'molda',
  envPrefix: 'MOLDA_',
  header: 'X-Molda-Session',
  folder: '.molda',
  configDir: 'molda',
  bridge: 'molda',
  testHook: '__moldaTest',
  mainHook: '__moldaMain'
} as const

/** The name as a person reads it, in every message and title. */
export const APP_TITLE = 'MOLDA'

/**
 * The window's class (the Wayland app id, the X11 class), by which the desktop finds MOLDA's entry and icon. The
 * package's desktop entries say it as `StartupWMClass`; `package.json`, `build/molda.desktop` and
 * `electron-builder.config.mjs` cannot import it, and `package.test.ts` holds what they make equal to it.
 */
export const WM_CLASS = 'molda'

/** The name of one of the app's environment variables. */
export const envName = (name: string): string => `${APP.envPrefix}${name}`

/** What Claude Code puts before the name of a tool of the app's MCP server. */
export const TOOL_PREFIX = `mcp__${APP.name}__`

export const toolName = (tool: string): string => `${TOOL_PREFIX}${tool}`

/**
 * The env prefixes of sibling apps whose session variables an agent must not inherit, when one of their sessions is
 * what started MOLDA. The one place another app's name is code.
 */
export const SIBLING_PREFIXES: readonly string[] = ['TORNO_', 'PINO_']
