import { expect, test } from 'vitest'
import { containerChecks } from './index'
import type { MainHost } from './main'

type State = Awaited<ReturnType<NonNullable<MainHost['engine']['runtime']>>>

/** A host's engine as far as the checks ask it. */
const hostWith = (where: 'native' | 'container' | undefined, state?: State) =>
  ({ engine: { ...(where ? { where: () => where } : {}), ...(state ? { runtime: async () => state } : {}) } }) as unknown as Pick<MainHost, 'engine'>

test('natively, and on a host before 1.2, there is no check', async () => {
  expect(await containerChecks(hostWith('native', { found: false }))).toEqual([])
  expect(await containerChecks(hostWith(undefined))).toEqual([])
})

test('in a container with a runtime that answers, one check that passes, with what was found', async () => {
  expect(await containerChecks(hostWith('container', { found: true, kind: 'podman', version: '5.2.0', usable: true }))).toEqual([
    { id: 'container', label: 'Podman is here', ok: true, found: '5.2.0' }
  ])
})

test('with no runtime, it fails, and how says what to install, for Docker and for Podman', async () => {
  const [check] = await containerChecks(hostWith('container', { found: false }))
  expect(check).toMatchObject({ id: 'container', ok: false, label: expect.stringMatching(/No Docker or Podman/), fix: expect.stringMatching(/Toolkits room/) })
  const commands = check!.how!.steps.map((step) => step.commands).join('\n')
  expect(commands).toMatch(/docker/)
  expect(commands).toMatch(/podman/)
})

test('with a runtime that does not answer, it fails with what it said, and how says how to start it', async () => {
  const [docker] = await containerChecks(hostWith('container', { found: true, kind: 'docker', version: '27.3.1', usable: false, problem: 'Docker did not answer: Cannot connect' }))
  expect(docker).toMatchObject({ id: 'container', ok: false, label: 'Docker does not answer', found: '27.3.1', fix: 'Docker did not answer: Cannot connect' })
  expect(docker!.how!.steps.map((step) => step.commands).join('\n')).toMatch(/systemctl enable --now docker/)
  const [podman] = await containerChecks(hostWith('container', { found: true, kind: 'podman', usable: false }))
  expect(podman!.how!.steps.map((step) => step.commands).join('\n')).toMatch(/podman/)
})

test('a host that cannot say of its runtime fails the check, never passes it', async () => {
  expect(await containerChecks(hostWith('container'))).toMatchObject([{ id: 'container', ok: false }])
})

type Environment = Awaited<ReturnType<MainHost['engine']['environment']>>
const REF = `ghcr.io/someone/kit-engine@sha256:${'a'.repeat(64)}`
const withImage = (environment: Environment) => {
  const host = hostWith('container', { found: true, kind: 'docker', version: '27.3.1', usable: true }) as unknown as { engine: Record<string, unknown> }
  host.engine.environment = async () => environment
  return host as unknown as Pick<MainHost, 'engine'>
}

test('given the action that gets it, the image is a check too: a first-run step while it is not here, with its size on the button', async () => {
  const checks = await containerChecks(withImage({ made: false, current: false, dir: '/opt/venv', problem: 'The image is not here yet: press Get the image.', image: { ref: REF, megabytes: 1200 } }), { imageAction: 'get-image' })
  expect(checks[1]).toEqual({
    id: 'image',
    label: "The engine's image is not here yet",
    ok: false,
    fix: 'The image is not here yet: press Get the image.',
    action: { id: 'get-image', label: 'Get the image, about 1,200 MB' },
    setup: true,
    waitsFor: 'container'
  })
})

test('with no size in the manifest the button says none; an image made from another lock is out of date, and no first-run step', async () => {
  const [, check] = await containerChecks(withImage({ made: true, current: false, dir: '/opt/venv', problem: 'Another uv.lock.', image: { ref: REF, bytes: 5 } }), { imageAction: 'get-image' })
  expect(check).toEqual({ id: 'image', label: "The engine's image is out of date", ok: false, fix: 'Another uv.lock.', action: { id: 'get-image', label: 'Get the image' }, waitsFor: 'container' })
})

test('here and current, it passes, and found is how big it is', async () => {
  const [, check] = await containerChecks(withImage({ made: true, current: true, dir: '/opt/venv', image: { ref: REF, megabytes: 1200, bytes: 1_234_567_890 } }), { imageAction: 'get-image' })
  expect(check).toEqual({ id: 'image', label: "The engine's image is here", ok: true, found: '1,235 MB' })
})

test('since 1.4, a runtime that was not asked about the image says nothing of it being missing, and no pull is offered', async () => {
  const problem = 'MOLDA could not ask Docker about the image: it did not answer within 5 s'
  const [, check] = await containerChecks(withImage({ made: false, current: false, dir: '/opt/venv', asked: false, problem, image: { ref: REF, megabytes: 1200 } }), { imageAction: 'get-image' })
  expect(check).toEqual({ id: 'image', label: "MOLDA could not ask about the engine's image", ok: false, fix: problem, waitsFor: 'container' })
})

test('natively there is no image check, nor without the action', async () => {
  const native = hostWith('native') as unknown as { engine: Record<string, unknown> }
  native.engine.environment = async () => ({ made: true, current: true, dir: '/x' })
  expect(await containerChecks(native as unknown as Pick<MainHost, 'engine'>, { imageAction: 'get-image' })).toEqual([])
  expect(await containerChecks(withImage({ made: false, current: false, dir: '/opt/venv' }))).toHaveLength(1)
})
