// On Linux the window's sandbox is never off without being said. The switch `no-sandbox` can come from the AppImage's
// own `AppRun`, which adds it where `unshare -Ur true` fails, from a command line or from `ELECTRON_DISABLE_SANDBOX`:
// whoever added it, the person is told at every start, with how to turn the sandbox on. MOLDA runs none of the
// commands. The manual's install page and the release notes give the same words (`sandbox.test.ts`). The words are
// Linux's, so on another platform nothing here is said or done.

import { sep } from 'node:path'
import { APP_TITLE } from '../shared/app'
import { howText, type NoticeHow } from '../shared/notice'

export const SANDBOX_TITLE = "The window's sandbox is off on this computer"

/** What an AppArmor profile is made for: the AppImage's file, or else the program itself. */
export interface Program {
  path: string
  appImage: boolean
}

/** `APPIMAGE` is MOLDA's only when the program runs from that AppImage's mount: MOLDA may be started from another's. */
export function programPath(env: Record<string, string | undefined>, execPath: string): Program {
  const { APPIMAGE: file, APPDIR: mount } = env
  return file && mount && execPath.startsWith(mount + sep) ? { path: file, appImage: true } : { path: execPath, appImage: false }
}

/** A path as a quoted attachment of an AppArmor profile, where these would be read as a pattern or end it. */
const attachment = (path: string): string => `"${path.replace(/[\\"*?[\]{}^]/g, '\\$&')}"`

function profileStep({ path, appImage }: Program): NoticeHow['steps'][number] {
  const named = appImage ? 'this AppImage' : "MOLDA's program"
  // A line of its own saying `EOF` would end the file there, and the shell would run what follows.
  if (/\p{Cc}/u.test(path)) {
    return { words: `1. Only MOLDA. The path of ${named} has a line break or another control character, which no profile can name. Rename it, then start MOLDA again.`, commands: '' }
  }
  return {
    words: `1. Only MOLDA: an AppArmor profile for ${named}, at ${path}. The profile names that one path. If the file moves or gets another name, as a new version does, run these again with the new path.`,
    commands: [
      "sudo tee /etc/apparmor.d/molda >/dev/null <<'EOF'",
      'abi <abi/4.0>,',
      'include <tunables/global>',
      '',
      `profile molda ${attachment(path)} flags=(unconfined) {`,
      '  userns,',
      '}',
      'EOF',
      'sudo apparmor_parser -r /etc/apparmor.d/molda'
    ].join('\n')
  }
}

export function sandboxHow(program: Program): NoticeHow {
  return {
    label: 'How to turn it on',
    intro:
      "The sandbox keeps what runs in MOLDA's window, toolkits' views too, apart from the rest of your computer. On Ubuntu 23.10 and later, the usual cause is that AppArmor stops programs from making user namespaces. The first way below allows that for MOLDA alone, the second for every program. Both need sudo, so MOLDA runs neither. Run one yourself, then close MOLDA and start it again. If you turned the sandbox off yourself with --no-sandbox or ELECTRON_DISABLE_SANDBOX, take that away instead.",
    steps: [
      profileStep(program),
      {
        words:
          '2. Every program: a sysctl. This one is system-wide. Any program on your computer can then make user namespaces, which Ubuntu restricts for safety. To undo it, delete the file and restart the computer.',
        commands: [
          "echo 'kernel.apparmor_restrict_unprivileged_userns=0' | sudo tee /etc/sysctl.d/60-molda-userns.conf",
          'sudo sysctl --system'
        ].join('\n')
      }
    ]
  }
}

export type SandboxChoice = 'nothing' | 'notice' | 'quit'

/** What is done at a start. Nothing off Linux, and nothing under test: Playwright adds the switch itself. */
export function sandboxChoice({ off, underTest, required = false, platform = process.platform }: { off: boolean; underTest: boolean; required?: boolean; platform?: NodeJS.Platform }): SandboxChoice {
  if (platform !== 'linux' || !off || underTest) return 'nothing'
  return required ? 'quit' : 'notice'
}

export interface SandboxDeps {
  /** Electron's `app.commandLine.hasSwitch`. */
  hasSwitch(name: string): boolean
  underTest: boolean
  /** `requireSandbox` of the config. */
  required: boolean
  program: Program
  notify(id: string, text: string, how: NoticeHow): void
  /** Shows these in a dialog, and returns once it is closed. */
  refuse(title: string, text: string): Promise<void>
  /** `process.platform`, unless a test says another. */
  platform?: NodeJS.Platform
}

/** Says what has to be said of the sandbox at a start. Answers whether MOLDA goes on. */
export async function heedSandbox({ hasSwitch, underTest, required, program, notify, refuse, platform }: SandboxDeps): Promise<boolean> {
  const choice = sandboxChoice({ off: hasSwitch('no-sandbox'), underTest, required, platform })
  if (choice === 'notice') notify('sandbox-off', SANDBOX_TITLE, sandboxHow(program))
  if (choice !== 'quit') return true
  await refuse(SANDBOX_TITLE, `${howText(sandboxHow(program))}\n\nconfig.json says "requireSandbox": true, so ${APP_TITLE} will quit.`)
  return false
}
