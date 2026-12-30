import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Some tests start Git or flush files to the disk, which is slow on a busy computer.
    testTimeout: 30_000,
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs']
  }
})
