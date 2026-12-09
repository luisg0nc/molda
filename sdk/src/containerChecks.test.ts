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
