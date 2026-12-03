import { defineConfig } from 'vitest/config'

// `pnpm -C host test:package`, after `pnpm package`: what the package holds, read from `dist-package/`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['package.test.ts'],
    testTimeout: 60_000
  }
})
