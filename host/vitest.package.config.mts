import { defineConfig } from 'vitest/config'

// `pnpm -C host test:package`, after `pnpm package`: what the package holds, read from `dist-package/`. Each of the two
// files stands aside off its platform.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['package.test.ts', 'package.mac.test.ts'],
    testTimeout: 60_000
  }
})
