// The check every toolkit that offers a container gives while its engine runs in one (Since 1.2): that a runtime is
// here and answers. The toolkit spreads what this answers into its own answer to `readiness.register`; natively it is
// nothing. MOLDA runs none of the commands it offers: they are the person's.

import type { MainHost, ReadinessCheck } from './main'

const NAMES = { docker: 'Docker', podman: 'Podman' } as const

const INSTALL: NonNullable<ReadinessCheck['how']> = {
  label: 'How to get Docker or Podman',
  intro: 'Either one will do. Install it, then press Check again.',
  steps: [
    { words: 'Podman on Debian or Ubuntu:', commands: 'sudo apt install podman' },
    { words: 'Podman on Fedora:', commands: 'sudo dnf install podman' },
    { words: 'Podman on Arch:', commands: 'sudo pacman -S podman' },
    { words: 'Docker on Debian or Ubuntu, then log out and in again:', commands: 'sudo apt install docker.io\nsudo usermod -aG docker "$USER"' },
    { words: 'Podman on a Mac, with Homebrew:', commands: 'brew install podman\npodman machine init\npodman machine start' }
  ]
}

const START: Record<keyof typeof NAMES, NonNullable<ReadinessCheck['how']>> = {
  docker: {
    label: 'How to get Docker to answer',
    intro: 'Docker is here but its service does not answer you. Then press Check again.',
    steps: [
      { words: 'Start its service:', commands: 'sudo systemctl enable --now docker' },
      { words: 'Let your user use it, then log out and in again:', commands: 'sudo usermod -aG docker "$USER"' },
      { words: 'On a Mac, open Docker Desktop.', commands: '' }
    ]
  },
  podman: {
    label: 'How to get Podman to answer',
    intro: 'Podman is here but does not answer. Then press Check again.',
    steps: [
      { words: 'Set it up again for your user:', commands: 'podman system migrate' },
      { words: 'On a Mac, start its machine:', commands: 'podman machine init\npodman machine start' }
    ]
  }
}

/**
 * The check `container`, while the toolkit's engine runs in a container (`host.engine.where()`): it passes while Docker
 * or Podman is here and answers, and fails with a `how` the person follows where not. Natively, and on a host before
 * 1.2, it answers no check. Spread it into the answer of the toolkit's own readiness check:
 *
 * ```ts
 * host.readiness.register(async () => [...(await containerChecks(host)), ...myChecks()])
 * ```
 */
export async function containerChecks(host: Pick<MainHost, 'engine'>): Promise<ReadinessCheck[]> {
  if (host.engine.where?.() !== 'container') return []
  const state = await host.engine.runtime?.()
  if (!state || !state.found) {
    return [
      {
        id: 'container',
        label: 'No Docker or Podman was found',
        ok: false,
        fix: 'Install one, or choose to run the engine on this computer in the Toolkits room.',
        how: INSTALL
      }
    ]
  }
  const name = NAMES[state.kind]
  const found = state.version ? { found: state.version } : {}
  if (state.usable) return [{ id: 'container', label: `${name} is here`, ok: true, ...found }]
  return [{ id: 'container', label: `${name} does not answer`, ok: false, ...found, fix: state.problem ?? `${name} does not answer.`, how: START[state.kind] }]
}
