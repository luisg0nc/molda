import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyLoginPath, fallbackDirs, mergedPath, pathBetweenMarkers, shellPath } from './loginPath'

const home = '/srv/me'

describe('fallbackDirs', () => {
  it('on linux is the three it was', () => {
    expect(fallbackDirs(home, 'linux')).toEqual([`${home}/.local/bin`, '/usr/local/bin', `${home}/.claude/local`])
  })
  it('on darwin adds /opt/homebrew/bin after /usr/local/bin', () => {
    expect(fallbackDirs(home, 'darwin')).toEqual([`${home}/.local/bin`, '/usr/local/bin', '/opt/homebrew/bin', `${home}/.claude/local`])
  })
})

describe('mergedPath', () => {
  it('puts the shell first, then the rest of the current PATH, then the fallbacks that exist', () => {
    const exists = (dir: string): boolean => dir === '/usr/local/bin' || dir === `${home}/.local/bin`
    expect(mergedPath('/a:/b', '/b:/usr/bin', home, exists, 'linux')).toBe(`/a:/b:/usr/bin:${home}/.local/bin:/usr/local/bin`)
  })
  it('has no entry twice and none empty or relative', () => {
    expect(mergedPath('/a::rel:/a', ':/c:bin', home, () => false)).toBe('/a:/c')
  })
  it('without a shell takes the current PATH and the fallbacks', () => {
    expect(mergedPath(null, '/usr/bin:/bin', home, () => true, 'linux')).toBe(`/usr/bin:/bin:${home}/.local/bin:/usr/local/bin:${home}/.claude/local`)
  })
  it('on darwin with no shell answer still finds /opt/homebrew/bin when it exists', () => {
    // What an app opened from Finder starts with.
    const exists = (dir: string): boolean => dir === '/opt/homebrew/bin' || dir === `${home}/.local/bin`
    expect(mergedPath(null, '/usr/bin:/bin', home, exists, 'darwin')).toBe(`/usr/bin:/bin:${home}/.local/bin:/opt/homebrew/bin`)
  })
})

describe('pathBetweenMarkers', () => {
  it('ignores what the rc files print', () => {
    expect(pathBetweenMarkers('hello\n__MOLDA_PATH__/x:/y__MOLDA_PATH__\n')).toBe('/x:/y')
    expect(pathBetweenMarkers('noise')).toBeNull()
    expect(pathBetweenMarkers('__MOLDA_PATH__/x')).toBeNull()
  })
})

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function shellScript(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'molda-shell-'))
  made.push(dir)
  const file = join(dir, 'sh')
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

describe('shellPath', () => {
  it('reads the PATH after the noise', async () => {
    const shell = shellScript('echo "welcome from rc"; printf "\\n__MOLDA_PATH__/q:/r__MOLDA_PATH__\\n"')
    expect(await shellPath(shell)).toBe('/q:/r')
  })
  it('kills a shell that hangs', async () => {
    const shell = shellScript('exec sleep 30')
    const t = Date.now()
    expect(await shellPath(shell, 300)).toBeNull()
    expect(Date.now() - t).toBeLessThan(5000)
  })
  it('gives null for a shell that does not exist', async () => {
    expect(await shellPath('/no/such/shell')).toBeNull()
  })
})

describe('applyLoginPath', () => {
  const login = (): NodeJS.ProcessEnv => ({ PATH: '/usr/bin', SHELL: shellScript('printf "__MOLDA_PATH__/z__MOLDA_PATH__"') })
  it('does nothing under test', async () => {
    const env: NodeJS.ProcessEnv = { ...login(), MOLDA_TEST: '1' }
    await applyLoginPath(env)
    expect(env.PATH).toBe('/usr/bin')
  })
  // For a spec of what a start from Finder finds (`e2e/packaged.mac.spec.ts`).
  it('asks the shell under test where the test asks for it, and with no answer adds the usual folders', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const env: NodeJS.ProcessEnv = { PATH: '/no/such/bin', SHELL: shellScript('exec sleep 30'), MOLDA_TEST: '1', MOLDA_TEST_LOGIN_PATH: '1' }
    await applyLoginPath(env, 300)
    expect(env.PATH).toBe(mergedPath(null, '/no/such/bin', homedir(), existsSync))
    // The usual folders are there on any computer that runs this: `/usr/local/bin` at least.
    expect(env.PATH).not.toBe('/no/such/bin')
    expect(err).toHaveBeenCalledOnce()
    err.mockRestore()
  })
  it('without MOLDA_TEST the switch of the tests does nothing', async () => {
    const without = login()
    const withIt: NodeJS.ProcessEnv = { ...without, MOLDA_TEST_LOGIN_PATH: '1' }
    const withNothing: NodeJS.ProcessEnv = { ...without, MOLDA_TEST_LOGIN_PATH: '0' }
    for (const env of [without, withIt, withNothing]) await applyLoginPath(env)
    expect(without.PATH!.startsWith('/z:/usr/bin')).toBe(true)
    expect([withIt.PATH, withNothing.PATH]).toEqual([without.PATH, without.PATH])
  })
  it("sets the PATH to the login shell's", async () => {
    const env = login()
    await applyLoginPath(env)
    expect(env.PATH!.startsWith('/z:/usr/bin')).toBe(true)
  })
  it('on failure keeps the current PATH, says so without the shell output, and still adds fallbacks', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const shell = shellScript('echo secret-output; exit 1')
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', SHELL: shell }
    await applyLoginPath(env)
    expect(env.PATH!.startsWith('/usr/bin')).toBe(true)
    expect(err).toHaveBeenCalledOnce()
    expect(String(err.mock.calls[0][0])).toContain(shell)
    expect(String(err.mock.calls[0][0])).not.toContain('secret-output')
    err.mockRestore()
  })
})
