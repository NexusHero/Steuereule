import { defineConfig } from 'vitest/config'
import base from './vitest.config'

// The tests of the wage tax's Stryker run (stryker.wage-tax.config.json): the wage tax tests only. See
// vitest.mutation-tariff.config.ts for why the two runs keep apart.
export default defineConfig({ ...base, test: { ...base.test, include: ['src/wage-tax/**/*.test.ts'] } })
