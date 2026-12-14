// A toolkit for the tests whose engine may run in a container: a box's build runs the engine, which writes what the
// box says into the build's folder, or waits until the build is cancelled. It builds in a container alone. Its checks
// are those the SDK's containerChecks gives, written out here, since a fixture imports nothing.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const NAMES = { docker: 'Docker', podman: 'Podman' }

async function checks(host) {
  if (host.engine.where?.() !== 'container') return [{ id: 'native', label: 'Runs on this computer', ok: true }]
  const runtime = await host.engine.runtime()
  const container = runtime.found && runtime.usable ? { id: 'container', label: `${NAMES[runtime.kind]} is here`, ok: true } : { id: 'container', label: 'No Docker or Podman was found', ok: false }
  const environment = await host.engine.environment()
  if (environment.made && environment.current) return [container, { id: 'image', label: "The engine's image is here", ok: true }]
  if (environment.asked === false) return [container, { id: 'image', label: "MOLDA could not ask about the engine's image", ok: false, fix: environment.problem, waitsFor: 'container' }]
  const megabytes = environment.image?.megabytes
  const label = megabytes === undefined ? 'Get the image' : `Get the image, about ${megabytes.toLocaleString('en-US')} MB`
  const image = { id: 'image', label: "The engine's image is not here yet", ok: false, fix: environment.problem, action: { id: 'get-image', label }, setup: true, waitsFor: 'container' }
  return [container, image]
}

export function activate(host) {
  host.readiness.register(() => checks(host))
  host.readiness.onAction('get-image', (say, signal) => host.engine.sync({ project: 'engine' }, say, signal))
  host.items.registerKind({
    kind: 'box',
    name: 'Box',
    long: true,
    sources: ['box.txt'],
    create: () => ({ 'box.txt': 'first' }),
    async build(item, { out, signal, progress }) {
      if (host.engine.where?.() !== 'container') return { ok: false, problems: [{ message: 'Boxed builds in a container alone.' }] }
      const words = (await readFile(join(item.dir, 'box.txt'), 'utf8')).trim()
      const engine = host.engine.start(await host.engine.python({ project: 'engine', module: 'boxed_engine', args: [out, words], writes: [out] }))
      progress('boxing', 0.5)
      const stop = () => void engine.dispose()
      signal.addEventListener('abort', stop, { once: true })
      const { code } = await engine.exited
      signal.removeEventListener('abort', stop)
      if (signal.aborted) throw new Error('Stopped.')
      if (code !== 0) return { ok: false, problems: [{ message: `The engine ended with ${code}: ${engine.stderrTail()}` }] }
      const made = await readFile(join(out, 'made.txt'), 'utf8')
      return { ok: true, verdict: `Boxed: ${made}` }
    }
  })
}
