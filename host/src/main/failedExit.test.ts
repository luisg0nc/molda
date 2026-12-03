import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { failedExit } from './failedExit'

test('a failure is logged, what runs is ended, and only then does the app exit with 1', async () => {
  const done: string[] = []
  const fail = failedExit({
    ends: [() => done.push('sessions'), () => done.push('engines')],
    exit: (code) => done.push(`exit ${code}`),
    log: (e) => done.push((e as Error).message)
  })
  // As a start that rejects reaches it.
  await Promise.reject(new Error('no start')).catch(fail)
  expect(done).toEqual(['no start', 'sessions', 'engines', 'exit 1'])
})

test('one that cannot be ended stops neither the others nor the exit', () => {
  const done: unknown[] = []
  const broken = new Error('not there yet')
  failedExit({
    ends: [
      () => {
        throw broken
      },
      () => done.push('engines')
    ],
    exit: (code) => done.push(code),
    log: (e) => done.push(e)
  })('why')
  expect(done).toEqual(['why', broken, 'engines', 1])
})

test('with no log named, it writes to the console', () => {
  const written = vi.spyOn(console, 'error').mockImplementation(() => {})
  failedExit({ ends: [], exit: () => {} })('why')
  expect(written).toHaveBeenCalledWith('why')
  written.mockRestore()
})

// `app.exit` skips `will-quit`, where a quit ends what runs. `index.ts` cannot be imported here, so it is read.
test('main exits through it alone, on an uncaught error and on a start that rejects', () => {
  const main = readFileSync(join(__dirname, 'index.ts'), 'utf8')
  expect(main.match(/app\.exit\b.*/g)).toEqual(['app.exit(code)'])
  // An action or a job may have a process of its own, which only its signal ends.
  expect(main).toContain('ends: [() => cancelActions?.(), () => jobs.close(), () => sessions?.killAll(), () => engines.killAll()]')
  expect(main).toContain("process.on('uncaughtException', fail)")
  expect(main).toContain('await start().catch(fail)')
})
