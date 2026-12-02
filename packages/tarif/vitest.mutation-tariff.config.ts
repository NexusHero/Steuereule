import { configDefaults, defineConfig } from 'vitest/config'
import base from './vitest.config'

// The tests of the tariff's Stryker run (stryker.config.json): everything but the wage tax, which has its own run
// (stryker.wage-tax.config.json). Its references run the BMF pseudocode on BigDecimal some hundred times; in one dry
// run beside them the tariff's every-euro checks, slowed by the instrumentation, would share the CPU with them.
export default defineConfig({ ...base, test: { ...base.test, exclude: [...configDefaults.exclude, 'src/wage-tax/**'] } })
