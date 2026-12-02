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
      // generated/: the BMF pseudocode translated by pap-compiler.ts, checked line for line against the XML
      // (pap-generated.test.ts) and against the BMF calculators. It holds the PAP's paths for Versorgungsbezüge,
      // sonstige Bezüge and the Altersentlastungsbetrag, which the public API does not pass, so its line count says
      // nothing about the tests. The compiler itself is measured.
      exclude: ['src/**/*.test.ts', 'src/**/*.bench.ts', 'src/wage-tax/generated/**'],
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
})
