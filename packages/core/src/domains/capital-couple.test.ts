import { describe, expect, it } from 'vitest'
import { coupleFlatRateCapital } from './capital'

// § 20 Abs. 9 Satz 2 EStG: joint Sparer-Pauschbetrag 1.602 € (2022), 2.000 € from 2023 (§ 20 Abs. 9 Satz 1
// and 2 EStG in the current text, gesetze-im-internet.de).
describe('coupleFlatRateCapital', () => {
  const record = { incomeEur: 9_600, capitalGainsTaxWithheldEur: 1_862, soliWithheldEur: 102, churchTaxWithheldEur: 148, owner: null }

  it('takes the joint Sparer-Pauschbetrag off once and credits what the banks withheld', () => {
    // 9.600 − 2.000 = 7.600; 1.862 + 102 = 1.964
    expect(coupleFlatRateCapital(2025, record)).toEqual({ incomeEur: 7_600, withheldEur: 1_964, incomeOfBEur: 0, churchTaxWithheldEur: 148 })
  })

  it('uses the 2022 allowance of 1.602 €', () => {
    // 9.600 − 1.602 = 7.998
    expect(coupleFlatRateCapital(2022, record).incomeEur).toBe(7_998)
  })

  it('gives B all of an own depot and half of a joint one; A’s or unrecorded is A’s', () => {
    expect(coupleFlatRateCapital(2025, { ...record, owner: 'B' }).incomeOfBEur).toBe(7_600)
    expect(coupleFlatRateCapital(2025, { ...record, owner: 'gemeinsam' }).incomeOfBEur).toBe(3_800)
    expect(coupleFlatRateCapital(2025, { ...record, owner: 'A' }).incomeOfBEur).toBe(0)
  })

  it('never below 0 when the income stays under the allowance', () => {
    expect(coupleFlatRateCapital(2025, { ...record, incomeEur: 1_500 }).incomeEur).toBe(0)
  })

  it('is empty without a record', () => {
    expect(coupleFlatRateCapital(2025, null)).toEqual({ incomeEur: 0, withheldEur: 0, incomeOfBEur: 0, churchTaxWithheldEur: 0 })
  })
})
