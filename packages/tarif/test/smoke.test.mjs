// Smoke test of the BUILT package as a consumer sees it: plain Node ESM, no bundler, no TypeScript.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculateIncomeTax, SUPPORTED_TAX_YEARS } from '../dist/public-api.js'

test('single filer, BMF reference value 2026', () => {
  assert.deepEqual(calculateIncomeTax({ taxableIncome: 17798, year: 2026 }), {
    incomeTax: 1034,
    solidaritySurcharge: 0,
    churchTax: 0,
    total: 1034,
  })
})

test('joint filers pay twice the tax on half the income', () => {
  const joint = calculateIncomeTax({ taxableIncome: 40000, year: 2026, filing: 'joint' })
  const half = calculateIncomeTax({ taxableIncome: 20000, year: 2026 })
  assert.equal(joint.incomeTax, 2 * half.incomeTax)
})

test('church tax is a share of the income tax', () => {
  const r = calculateIncomeTax({ taxableIncome: 60000, year: 2025, churchTaxRate: 0.09 })
  assert.equal(r.churchTax, Math.floor(r.incomeTax * 0.09))
})

test('invalid input throws a RangeError', () => {
  assert.throws(() => calculateIncomeTax({ taxableIncome: 1000, year: 2019 }), RangeError)
  assert.throws(() => calculateIncomeTax({ taxableIncome: -1, year: 2026 }), RangeError)
  assert.deepEqual([...SUPPORTED_TAX_YEARS], [2022, 2023, 2024, 2025, 2026])
})
