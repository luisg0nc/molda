import { defineConfig } from '@playwright/test'

// The specs of the packaged app: they start `dist-package/linux-unpacked` (`pnpm package` first), always with
// MOLDA_TEST=1 so no window is ever shown (`launch.ts`). Run by `pnpm -C host test:package`. One worker: the tests share
// one GPU and display.
export default defineConfig({
  testDir: '.',
  workers: 1,
  // As the specs of the built app: a runner's timing flakes one now and then, and it is slower.
  retries: process.env.CI ? 1 : 0,
  timeout: process.env.CI ? 120_000 : 60_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: [['list']],
  outputDir: './.results'
})
