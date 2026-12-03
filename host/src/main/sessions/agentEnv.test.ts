import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SIBLING_PREFIXES } from '../../shared/app'
import { agentEnv, withoutSession } from './agentEnv'

// What a session of an outer MOLDA gave it, when MOLDA was started from inside one.
const OUTER = { MOLDA_SESSION: 'outer-token', MOLDA_PROJECT_ID: 'outer-project', MOLDA_SESSION_ID: 'outer-session' }
/** The same of a sibling app's session. */
const SIBLING = Object.fromEntries(SIBLING_PREFIXES.flatMap((prefix) => ['SESSION', 'OBJECT', 'SESSION_ID'].map((name) => [`${prefix}${name}`, 'sibling'])))

describe('withoutSession', () => {
  it("takes out what an outer MOLDA's session gave it, and keeps MOLDA's switches and the rest", () => {
    expect(withoutSession({ ...OUTER, ...SIBLING, MOLDA_TEST: '1', PATH: '/bin', GONE: undefined })).toEqual({ MOLDA_TEST: '1', PATH: '/bin' })
  })
})

describe('in an AppImage', () => {
  const APPDIR = '/tmp/.mount_moldaAb'
  // What the AppImage's runtime and AppRun set. With nothing set before, AppRun leaves an empty entry behind.
  const MOUNTED = {
    APPDIR,
    APPIMAGE: '/srv/a/molda.AppImage',
    ARGV0: './molda.AppImage',
    OWD: '/srv/a',
    PATH: `${APPDIR}:${APPDIR}/usr/sbin:/usr/bin:/bin`,
    LD_LIBRARY_PATH: `${APPDIR}/usr/lib:`,
    XDG_DATA_DIRS: `${APPDIR}/usr/share:/usr/share/gnome:/usr/share/`,
    GSETTINGS_SCHEMA_DIR: `${APPDIR}/usr/share/glib-2.0/schemas:`
  }

  it("gives nothing MOLDA starts the mount's folders or the runtime's variables", () => {
    const said = { PATH: '/usr/bin:/bin', XDG_DATA_DIRS: '/usr/share/gnome:/usr/share/' }
    expect(withoutSession(MOUNTED, 'linux')).toEqual(said)
    expect(agentEnv(MOUNTED, 'linux')).toEqual(said)
  })

  it.each(['darwin', 'win32'] as const)('APPIMAGE handling runs on linux alone: on %s nothing of it is touched', (platform) => {
    expect(withoutSession(MOUNTED, platform)).toEqual(MOUNTED)
    expect(agentEnv(MOUNTED, platform)).toEqual(MOUNTED)
  })

  it("keeps the person's own entries, and a folder that only begins with the mount's name", () => {
    expect(withoutSession({ APPDIR, LD_LIBRARY_PATH: `${APPDIR}/usr/lib:/opt/lib:${APPDIR}-other` }, 'linux')).toEqual({
      LD_LIBRARY_PATH: `/opt/lib:${APPDIR}-other`
    })
  })

  it('changes nothing outside an AppImage', () => {
    for (const appdir of [undefined, '', '/']) {
      const env = { PATH: '/usr/bin:', LD_LIBRARY_PATH: '/opt/lib:', ARGV0: 'zsh', OWD: '/o', ...(appdir === undefined ? {} : { APPDIR: appdir }) }
      expect(withoutSession(env, 'linux')).toEqual(env)
    }
  })
})

describe('agentEnv', () => {
  it("takes out an outer MOLDA's session, MOLDA's own switches and the marks of a Claude Code session", () => {
    const own = { MOLDA_TEST: '1', MOLDA_AGENT_CMD: 'node x', MOLDA_CONFIG: '/c', MOLDA_PROJECT: '/p', MOLDA_DEBUG: '1' }
    expect(agentEnv({ ...OUTER, ...own, CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'kept', PATH: '/bin' })).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'kept', PATH: '/bin' })
  })

  it('hands the agent none of the switches listed at the top of main', () => {
    const listed = [...readFileSync(join(__dirname, '../index.ts'), 'utf8').matchAll(/^\/\/ {3}(MOLDA_[A-Z_]+)=/gm)].map((line) => line[1])
    // The list was found, with the two that name folders of a test or of MOLDA's own.
    expect(listed).toEqual(expect.arrayContaining(['MOLDA_TEST', 'MOLDA_TOOLKITS', 'MOLDA_TEST_PROFILE']))
    expect(agentEnv({ ...Object.fromEntries(listed.map((name) => [name, '/x'])), PATH: '/bin' })).toEqual({ PATH: '/bin' })
  })

  it('gives the agent no session token of a sibling app that started MOLDA', () => {
    const [sibling] = SIBLING_PREFIXES
    expect(agentEnv({ [`${sibling}SESSION`]: 'x', MOLDA_SESSION: 'y', PATH: '/bin' })).toEqual({ PATH: '/bin' })
  })

  it.each(['TORNO_SESSION', 'PINO_SESSION', 'TORNO_PROJECT_ID', 'PINO_PROJECT_ID'])('does not hand the agent the %s of the environment MOLDA was started from', (name) => {
    expect(agentEnv({ [name]: 'outer', PATH: '/bin' })).toEqual({ PATH: '/bin' })
  })
})
