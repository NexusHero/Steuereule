// #651 — the tax class comparison endpoint: what it takes from the query string, and what it refuses before the
// service runs. The service itself is tested in tax-class-comparison.service.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { InvalidInputError } from '../src/common/domain-error.js'
import { TaxClassComparisonController } from '../src/tax-class-comparison/tax-class-comparison.controller.js'
import type { TaxClassComparisonService } from '../src/tax-class-comparison/tax-class-comparison.service.js'

function controller() {
  const getComparison = vi.fn().mockResolvedValue({ kind: 'offen' })
  const service = { getComparison } as unknown as TaxClassComparisonService
  return { endpoint: new TaxClassComparisonController(service), getComparison }
}

describe('TaxClassComparisonController', () => {
  it('passes only the given wages and church tax rates to the service, as numbers', async () => {
    const { endpoint, getComparison } = controller()
    await endpoint.getComparison('user-1', 2026, '60000', '25000.5', '0.09', undefined)
    expect(getComparison).toHaveBeenCalledWith('user-1', 2026, { grossA: 6_000_000, grossB: 2_500_050, churchTaxA: 0.09 })
  })

  it('an empty or absent parameter is no input: the service reads the certificates', async () => {
    const { endpoint, getComparison } = controller()
    await endpoint.getComparison('user-1', 2025, '', undefined, '', undefined)
    expect(getComparison).toHaveBeenCalledWith('user-1', 2025, {})
  })

  it.each([
    ['no number', 'viel'],
    ['a negative wage', '-1'],
    ['more than two decimals', '1000.005'],
    ['a wage above the cap', '10000000.01'],
  ])('refuses %s as a wage, and does not call the service', (_case, raw) => {
    const { endpoint, getComparison } = controller()
    expect(() => endpoint.getComparison('user-1', 2026, raw, undefined, undefined, undefined)).toThrow(
      new InvalidInputError('QUERY_PARAMETER_INVALID', 'bruttoA must be an annual gross wage in euros, at most two decimals'),
    )
    expect(() => endpoint.getComparison('user-1', 2026, undefined, raw, undefined, undefined)).toThrow(/bruttoB/)
    expect(getComparison).not.toHaveBeenCalled()
  })

  it('refuses a church tax rate other than 0, 0.08 or 0.09', () => {
    const { endpoint, getComparison } = controller()
    expect(() => endpoint.getComparison('user-1', 2026, undefined, undefined, '0.1', undefined)).toThrow(
      new InvalidInputError('QUERY_PARAMETER_INVALID', 'kirchensteuerA must be one of 0, 0.08, 0.09'),
    )
    expect(() => endpoint.getComparison('user-1', 2026, undefined, undefined, undefined, 'x')).toThrow(/kirchensteuerB/)
    expect(getComparison).not.toHaveBeenCalled()
  })

  it('takes the highest wage it allows', async () => {
    const { endpoint, getComparison } = controller()
    await endpoint.getComparison('user-1', 2026, '10000000', undefined, '0', '0.08')
    expect(getComparison).toHaveBeenCalledWith('user-1', 2026, { grossA: 1_000_000_000, churchTaxA: 0, churchTaxB: 0.08 })
  })
})
