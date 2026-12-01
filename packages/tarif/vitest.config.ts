import { defineConfig } from 'vitest/config'

// The tariff is the one part of the repository that is verified against an outside reference (the BMF
// calculator and the BMF pseudocode), so the gate is as strict as the core's.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', ['lcov', { projectRoot: '../..' }]],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.bench.ts', 'src/__fixtures__/**'],
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
})
