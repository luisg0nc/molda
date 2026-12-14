// The checks every toolkit that offers a container gives while its engine runs in one (Since 1.2): that a runtime is
// here and answers, and, given the action that gets it, that its image is. The toolkit spreads what this answers into
// its own answer to `readiness.register`; natively it is nothing. MOLDA runs none of the commands it offers: they are
// the person's.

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

/** The check of the engine's image, where the toolkit names the action of its that gets it. */
async function imageCheck(host: Pick<MainHost, 'engine'>, action: string): Promise<ReadinessCheck> {
  const environment = await host.engine.environment()
  // Since 1.4: nothing is known of the image, so it is not said to be missing, and getting it is not offered.
  if (environment.asked === false) {
    return { id: 'image', label: "MOLDA could not ask about the engine's image", ok: false, ...(environment.problem ? { fix: environment.problem } : {}), waitsFor: 'container' }
  }
  const megabytes = environment.image?.megabytes
  if (environment.made && environment.current) {
    const bytes = environment.image?.bytes
    return { id: 'image', label: "The engine's image is here", ok: true, ...(bytes === undefined ? {} : { found: `${Math.round(bytes / 1_000_000).toLocaleString('en-US')} MB` }) }
  }
  return {
    id: 'image',
    label: environment.made ? "The engine's image is out of date" : "The engine's image is not here yet",
    ok: false,
    ...(environment.problem ? { fix: environment.problem } : {}),
    action: { id: action, label: megabytes === undefined ? 'Get the image' : `Get the image, about ${megabytes.toLocaleString('en-US')} MB` },
    // An image that never came is a first-run step; one that is out of date is not.
    ...(environment.made ? {} : { setup: true as const }),
    waitsFor: 'container'
  }
}

/**
 * The checks of a toolkit's engine while it runs in a container (`host.engine.where()`). `container` passes while
 * Docker or Podman is here and answers, and fails with a `how` the person follows where not. Given `imageAction`, the id
 * of the toolkit's action that gets the image (its `readiness.onAction` calls `host.engine.sync`), `image` says whether
 * the image is here and made from the toolkit's `uv.lock`: a first-run step until it is, whose button says about how
 * much there is to download where the manifest says. Where the runtime gave no answer about the image (`environment()`'s
 * `asked: false`, 1.4), `image` fails with why and has no button. Natively, and on a host before 1.2, it answers no
 * check. Spread it into the answer of the toolkit's own readiness check:
 *
 * ```ts
 * host.readiness.register(async () => [...(await containerChecks(host, { imageAction: 'get-image' })), ...myChecks()])
 * host.readiness.onAction('get-image', (say, signal) => host.engine.sync({ project: 'engine' }, say, signal))
 * ```
 */
export async function containerChecks(host: Pick<MainHost, 'engine'>, opts: { imageAction?: string } = {}): Promise<ReadinessCheck[]> {
  if (host.engine.where?.() !== 'container') return []
  const image = opts.imageAction === undefined ? [] : [await imageCheck(host, opts.imageAction)]
  return [await runtimeCheck(host), ...image]
}

async function runtimeCheck(host: Pick<MainHost, 'engine'>): Promise<ReadinessCheck> {
  const state = await host.engine.runtime?.()
  if (!state || !state.found) {
    return {
      id: 'container',
      label: 'No Docker or Podman was found',
      ok: false,
      fix: 'Install one, or choose to run the engine on this computer in the Toolkits room.',
      how: INSTALL
    }
  }
  const name = NAMES[state.kind]
  const found = state.version ? { found: state.version } : {}
  if (state.usable) return { id: 'container', label: `${name} is here`, ok: true, ...found }
  return { id: 'container', label: `${name} does not answer`, ok: false, ...found, fix: state.problem ?? `${name} does not answer.`, how: START[state.kind] }
}
