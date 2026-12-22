// The window's sandbox, never off without being said (`sandbox.ts`). What is chosen and the words; nothing here starts
// Electron.

import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { howText } from '../shared/notice'
import { heedSandbox, programPath, sandboxChoice, SANDBOX_TITLE, sandboxHow } from './sandbox'

const appImage = '/srv/a/Apps/MOLDA-1.0.0-x86_64.AppImage'
const commandsOf = (program: string): string[] => sandboxHow({ path: program, appImage: true }).steps.map((step) => step.commands)

describe('what is done at a start', () => {
  test('with the sandbox on, nothing', () => {
    expect(sandboxChoice({ off: false, underTest: false, platform: 'linux' })).toBe('nothing')
  })

  test('with the switch seen, the person is told', () => {
    expect(sandboxChoice({ off: true, underTest: false, platform: 'linux' })).toBe('notice')
  })

  test('under test, neither, whatever the switch and the config say', () => {
    expect(sandboxChoice({ off: true, underTest: true, platform: 'linux' })).toBe('nothing')
    expect(sandboxChoice({ off: true, underTest: true, required: true, platform: 'linux' })).toBe('nothing')
  })

  test('where the config requires the sandbox and it is off, MOLDA quits', () => {
    expect(sandboxChoice({ off: true, underTest: false, required: true, platform: 'linux' })).toBe('quit')
  })

  test('where it is required and on, nothing', () => {
    expect(sandboxChoice({ off: false, underTest: false, required: true, platform: 'linux' })).toBe('nothing')
  })

  test.each([false, true])('on darwin the sandbox notice is never sent and no AppArmor or sysctl word can show (required: %s)', async (required) => {
    const notify = vi.fn()
    const refuse = vi.fn(async () => {})
    const goOn = await heedSandbox({
      hasSwitch: () => true,
      underTest: false,
      required,
      program: { path: '/Applications/MOLDA.app/Contents/MacOS/MOLDA', appImage: false },
      notify,
      refuse,
      platform: 'darwin'
    })
    expect(goOn).toBe(true)
    expect(notify).not.toHaveBeenCalled()
    expect(refuse).not.toHaveBeenCalled()
  })

  test("a start that requires it shows the notice's words, and that MOLDA quits, sends no notice and does not go on", async () => {
    const program = { path: appImage, appImage: true }
    const shown: Array<{ title: string; text: string }> = []
    const notify = vi.fn()
    const goOn = await heedSandbox({
      hasSwitch: () => true,
      underTest: false,
      required: true,
      program,
      notify,
      refuse: async (title, text) => void shown.push({ title, text }),
      platform: 'linux'
    })
    expect(goOn).toBe(false)
    expect(notify).not.toHaveBeenCalled()
    expect(shown).toHaveLength(1)
    expect(shown[0].title).toBe(SANDBOX_TITLE)
    expect(shown[0].text).toContain(howText(sandboxHow(program)))
    expect(shown[0].text).toContain('"requireSandbox": true, so MOLDA will quit.')
  })

  test('on linux a start asks for the switch no-sandbox, and sends the notice with how to turn the sandbox on', async () => {
    const asked: string[] = []
    const notify = vi.fn()
    const goOn = await heedSandbox({
      hasSwitch: (name) => (asked.push(name), true),
      underTest: false,
      required: false,
      program: { path: appImage, appImage: true },
      notify,
      refuse: async () => {
        throw new Error('no dialog where nothing is required')
      },
      platform: 'linux'
    })
    expect(asked).toEqual(['no-sandbox'])
    expect(goOn).toBe(true)
    expect(notify.mock.calls).toEqual([['sandbox-off', SANDBOX_TITLE, sandboxHow({ path: appImage, appImage: true })]])
  })
})

describe('the words', () => {
  test('say that the sandbox is off, and how to turn it on', () => {
    expect(SANDBOX_TITLE).toBe("The window's sandbox is off on this computer")
    expect(sandboxHow({ path: appImage, appImage: true }).label).toBe('How to turn it on')
  })

  test('give two ways: the AppArmor profile for this AppImage first, then the sysctl, said to be system-wide', () => {
    const how = sandboxHow({ path: appImage, appImage: true })
    expect(how.steps).toHaveLength(2)
    const [narrow, wide] = how.steps
    expect(narrow.words).toContain('AppArmor profile for this AppImage')
    expect(narrow.commands).toBe(
      [
        "sudo tee /etc/apparmor.d/molda >/dev/null <<'EOF'",
        'abi <abi/4.0>,',
        'include <tunables/global>',
        '',
        `profile molda "${appImage}" flags=(unconfined) {`,
        '  userns,',
        '}',
        'EOF',
        'sudo apparmor_parser -r /etc/apparmor.d/molda'
      ].join('\n')
    )
    expect(wide.words).toContain('system-wide')
    expect(wide.commands).toBe(
      ["echo 'kernel.apparmor_restrict_unprivileged_userns=0' | sudo tee /etc/sysctl.d/60-molda-userns.conf", 'sudo sysctl --system'].join('\n')
    )
  })

  test('say that MOLDA runs neither', () => {
    expect(sandboxHow({ path: appImage, appImage: true }).intro).toContain('MOLDA runs neither')
  })

  test('outside an AppImage the profile is for the program, and no AppImage is spoken of', () => {
    const how = sandboxHow({ path: '/opt/molda/molda', appImage: false })
    expect(how.steps[0].words).toContain("AppArmor profile for MOLDA's program")
    expect(how.steps[0].words).not.toContain('AppImage')
    expect(how.steps[0].commands).toContain('profile molda "/opt/molda/molda" flags=(unconfined) {')
  })

  test("a path's characters that AppArmor reads as a pattern are taken as themselves", () => {
    expect(commandsOf('/srv/a/My Apps/M [1] {x}*?^"\\.AppImage')[0]).toContain(
      'profile molda "/srv/a/My Apps/M \\[1\\] \\{x\\}\\*\\?\\^\\"\\\\.AppImage" flags=(unconfined) {'
    )
  })

  test('a path with a line break gives no command to paste: it could end the file early and run what follows', () => {
    const how = sandboxHow({ path: '/tmp/a\nEOF\nrm x\n.AppImage', appImage: true })
    expect(how.steps[0].commands).toBe('')
    expect(how.steps[0].words).toContain('Rename')
  })
})

// The manual is of the version there is now, so its row reads the root's; a release's notes keep their own.
const { version: current } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
  version: string
}

// The manual's install page and the release notes give what the notice gives, with a stand-in for the person's path.
describe.each([
  ['manual/install.md', current],
  ['release-1.0.0.md', '1.0.0'],
  ['release-1.1.0.md', '1.1.0'],
  ['release-1.1.1.md', '1.1.1'],
  ['release-1.2.0.md', '1.2.0'],
  ['release-1.3.0.md', '1.3.0'],
  ['release-1.3.1.md', '1.3.1'],
  ['release-1.4.0.md', '1.4.0'],
  ['release-1.4.1.md', '1.4.1'],
  ['release-1.5.0.md', '1.5.0'],
  ['release-1.6.0.md', '1.6.0'],
  ['release-1.6.1.md', '1.6.1']
])('docs/%s', (file, version) => {
  const text = (): string => readFileSync(new URL(`../../../docs/${file}`, import.meta.url), 'utf8')
  /** Prose is wrapped in the file where the app wraps it as it draws. */
  const flat = (words: string): string => words.replace(/\s+/g, ' ')
  const how = sandboxHow({ path: `/path/to/MOLDA-${version}-x86_64.AppImage`, appImage: true })

  // A release's notes from before there was a Mac say nothing of one.
  test.skipIf(version === '1.0.0')('says that the section is for Linux', () => {
    expect(flat(text())).toContain("This section and what is under it are for Linux. On a Mac, MOLDA doesn't say this and doesn't read `requireSandbox`.")
  })

  test("has a section under the notice's title, with its words and its commands", () => {
    expect(text()).toContain(`\n## ${SANDBOX_TITLE}\n`)
    for (const words of [how.intro, ...how.steps.map((step) => step.words)]) expect(flat(text())).toContain(words)
    for (const { commands } of how.steps) expect(text()).toContain(`\`\`\`sh\n${commands}\n\`\`\``)
  })

  test('says what the tar.gz does instead, and how to require the sandbox', () => {
    expect(text()).toContain('\n### The .tar.gz refuses to start\n')
    expect(text()).toContain('"requireSandbox": true')
  })
})

describe('the program the profile is for', () => {
  const mounted = { APPIMAGE: appImage, APPDIR: '/tmp/.mount_MOLDAx' }

  test("in MOLDA's own AppImage it is the AppImage's file, not the program in its mount", () => {
    expect(programPath(mounted, '/tmp/.mount_MOLDAx/molda')).toEqual({ path: appImage, appImage: true })
  })

  test("another app's AppImage, which MOLDA was started from, is not it", () => {
    expect(programPath(mounted, '/opt/molda/molda')).toEqual({ path: '/opt/molda/molda', appImage: false })
    expect(programPath({ APPIMAGE: appImage }, '/opt/molda/molda')).toEqual({ path: '/opt/molda/molda', appImage: false })
  })
})
