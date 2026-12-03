import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { APP, APP_TITLE, envName, toolName, SIBLING_PREFIXES } from './app'
test('the app names', () => {
  expect(APP_TITLE).toBe('MOLDA')
  expect(APP).toEqual({ name: 'molda', envPrefix: 'MOLDA_', header: 'X-Molda-Session', folder: '.molda',
    configDir: 'molda', bridge: 'molda', testHook: '__moldaTest', mainHook: '__moldaMain' })
  expect(envName('TEST')).toBe('MOLDA_TEST')
  expect(toolName('project')).toBe('mcp__molda__project')
  expect(SIBLING_PREFIXES).toEqual(['TORNO_', 'PINO_'])
})

test('what cannot import app.ts holds the name in one variable, equal to APP.name', () => {
  expect(readFileSync(resolve(__dirname, '../../test/fake-agent.mjs'), 'utf8')).toMatch(new RegExp(`^const APP = '${APP.name}'$`, 'm'))
})
