import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from './tarif'
import { tariffFor } from './tariff-for'

describe('tariffFor', () => {
  it('is the basic tariff for a single return and the splitting tariff for a joint one', () => {
    expect(tariffFor('einzel', 2024)(60_000)).toBe(incomeTax(60_000, 2024))
    expect(tariffFor('zusammen', 2024)(60_000)).toBe(splittingTariff(60_000, 0, 2024))
  })
})
