import { defineConfig } from 'vitest/config'

// `pnpm test` runs the unit tests (*.test.ts and *.test.tsx). A component is drawn to markup (`react-dom/server`),
// so every test runs in node: no window is ever opened.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 10_000
  }
})
