import { asCents, centsFromEuro as euro } from '../common/cents'
// ADR-0129: what still lowers the tax of the running year, each lever with room and an example.
import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import { YEAR_END_LEVER_RULES, yearEndLevers, type YearEndLever, type YearEndLeverInput } from './year-end-levers'

const YEAR = 2026
const params = getTaxYearParameters(YEAR)

const base: YearEndLeverInput = {
  year: YEAR,
  filingType: 'einzel',
  taxableIncome: { from: euro(40_000), to: euro(44_000) },
  incomeTax: { from: euro(7_000), to: euro(8_500) },
  specialExpensesEur: euro(500),
  pensionEnteredEur: null,
  household: null,
  workExpensesEur: null,
}

const lever = <Id extends YearEndLever['id']>(levers: readonly YearEndLever[], id: Id) => levers.find((l): l is Extract<YearEndLever, { id: Id }> => l.id === id)

describe('yearEndLevers', () => {
  describe('altersvorsorge (§ 10 Abs. 3 EStG)', () => {
    it('names the room under the cap and what 1.000 € more saves, over the range of the taxable income', () => {
      const found = lever(yearEndLevers({ ...base, pensionEnteredEur: euro(9_000) }), 'altersvorsorge')
      const cap = params.provision.maxPensionProvisionEur
      const deductible = 1_000 * params.provision.pensionDeductibleShare
      expect(found).toEqual({
        id: 'altersvorsorge',
        capEur: euro(cap),
        enteredEur: euro(9_000),
        roomEur: euro(cap - 9_000),
        extraEur: euro(1_000),
        saving: { from: euro(Math.round(incomeTax(40_000, YEAR) - incomeTax(40_000 - deductible, YEAR))), to: euro(Math.round(incomeTax(44_000, YEAR) - incomeTax(44_000 - deductible, YEAR))) },
      })
    })
    it('is absent when the provisions are not known, and when the cap is used up', () => {
      expect(lever(yearEndLevers(base), 'altersvorsorge')).toBeUndefined()
      expect(lever(yearEndLevers({ ...base, pensionEnteredEur: euro(params.provision.maxPensionProvisionEur) }), 'altersvorsorge')).toBeUndefined()
    })
    it('is absent when no tax is due that more provision could lower', () => {
      expect(lever(yearEndLevers({ ...base, taxableIncome: { from: euro(5_000), to: euro(8_000) }, pensionEnteredEur: euro(0) }), 'altersvorsorge')).toBeUndefined()
    })
  })

  describe('haushalt (§ 35a EStG)', () => {
    it('names what is left of each cap and what must be spent to use it', () => {
      const found = lever(yearEndLevers({ ...base, household: { servicesEur: euro(2_000), craftsmenEur: euro(4_000) } }), 'haushalt')
      expect(found).toEqual({
        id: 'haushalt',
        services: { reductionEur: euro(400), roomEur: euro(params.householdServices.servicesMaxEur - 400), spendForRoomEur: euro((params.householdServices.servicesMaxEur - 400) / 0.2) },
        craftsmen: { reductionEur: euro(800), roomEur: euro(params.householdServices.craftsmenMaxEur - 800), spendForRoomEur: euro(2_000) },
      })
    })
    it('retains the exact spend for a single cent of headroom', () => {
      const result = lever(yearEndLevers({ ...base, household: { servicesEur: euro(0), craftsmenEur: asCents(599995) } }), 'haushalt')
      expect(result?.craftsmen).toEqual({ reductionEur: 119999, roomEur: 1, spendForRoomEur: 5 })
    })
    it('shows the full caps when nothing is entered yet', () => {
      const found = lever(yearEndLevers({ ...base, household: { servicesEur: euro(0), craftsmenEur: euro(0) } }), 'haushalt')
      expect(found?.craftsmen).toEqual({ reductionEur: euro(0), roomEur: euro(1_200), spendForRoomEur: euro(6_000) })
    })
    it('caps the reduction, so an amount above the cap leaves no room', () => {
      const found = lever(yearEndLevers({ ...base, household: { servicesEur: euro(0), craftsmenEur: euro(9_000) } }), 'haushalt')
      expect(found?.craftsmen).toEqual({ reductionEur: euro(1_200), roomEur: euro(0), spendForRoomEur: euro(0) })
    })
    it('is absent when both caps are used, when the amounts are not known, and when there is no tax to reduce', () => {
      expect(lever(yearEndLevers({ ...base, household: { servicesEur: euro(20_000), craftsmenEur: euro(6_000) } }), 'haushalt')).toBeUndefined()
      expect(lever(yearEndLevers(base), 'haushalt')).toBeUndefined()
      expect(lever(yearEndLevers({ ...base, incomeTax: { from: euro(0), to: euro(0) }, household: { servicesEur: euro(0), craftsmenEur: euro(0) } }), 'haushalt')).toBeUndefined()
    })
  })

  describe('pauschale (§ 9a EStG)', () => {
    const lumpSum = params.lumpSums.employee
    it('says how little is missing to the lump sum', () => {
      expect(lever(yearEndLevers({ ...base, workExpensesEur: euro(lumpSum - 130) }), 'pauschale')).toEqual({ id: 'pauschale', lumpSumEur: euro(lumpSum), expensesEur: euro(lumpSum - 130), gapEur: euro(130) })
    })
    it.each([
      ['far below the lump sum', lumpSum - YEAR_END_LEVER_RULES.lumpSumNearEur - 1],
      ['at the lump sum', lumpSum],
      ['above the lump sum', lumpSum + 400],
    ])('is absent %s', (_name, workExpensesEur) => {
      expect(lever(yearEndLevers({ ...base, workExpensesEur: euro(workExpensesEur) }), 'pauschale')).toBeUndefined()
    })
    it('still shows at the edge of "near"', () => {
      expect(lever(yearEndLevers({ ...base, workExpensesEur: euro(lumpSum - YEAR_END_LEVER_RULES.lumpSumNearEur) }), 'pauschale')?.gapEur).toBe(euro(YEAR_END_LEVER_RULES.lumpSumNearEur))
    })
  })

  describe('spende (§ 10b EStG)', () => {
    it('prices a donation of 100 € in full when the Sonderausgaben are above their lump sum', () => {
      expect(lever(yearEndLevers(base), 'spende')).toEqual({
        id: 'spende',
        exampleEur: euro(100),
        saving: { from: euro(Math.round(incomeTax(40_000, YEAR) - incomeTax(39_900, YEAR))), to: euro(Math.round(incomeTax(44_000, YEAR) - incomeTax(43_900, YEAR))) },
      })
    })
    it('counts only the part above the lump sum at the low end when no more than the lump sum is deducted', () => {
      const lumpSum = params.lumpSums.specialExpensesSingle
      const found = lever(yearEndLevers({ ...base, specialExpensesEur: euro(lumpSum) }), 'spende')
      expect(found?.saving).toEqual({ from: euro(Math.round(incomeTax(40_000, YEAR) - incomeTax(40_000 - (100 - lumpSum), YEAR))), to: euro(Math.round(incomeTax(44_000, YEAR) - incomeTax(43_900, YEAR))) })
    })
    it('uses the splitting tariff and the joint lump sum for a joint return', () => {
      const found = lever(yearEndLevers({ ...base, filingType: 'zusammen', taxableIncome: { from: euro(80_000), to: euro(80_000) }, specialExpensesEur: euro(900) }), 'spende')
      const saving = Math.round(splittingTariff(80_000, 0, YEAR) - splittingTariff(79_900, 0, YEAR))
      expect(found?.saving).toEqual({ from: euro(saving), to: euro(saving) })
    })
    it('is absent when no tax is due', () => {
      expect(lever(yearEndLevers({ ...base, taxableIncome: { from: euro(3_000), to: euro(6_000) } }), 'spende')).toBeUndefined()
    })
  })

  it('lists the levers in a fixed order', () => {
    const levers = yearEndLevers({ ...base, pensionEnteredEur: euro(0), household: { servicesEur: euro(0), craftsmenEur: euro(0) }, workExpensesEur: euro(params.lumpSums.employee - 50) })
    expect(levers.map((l) => l.id)).toEqual(['altersvorsorge', 'haushalt', 'pauschale', 'spende'])
  })

  it('has no lever for a year without tariff', () => {
    expect(yearEndLevers({ ...base, year: 2019, pensionEnteredEur: euro(0), household: { servicesEur: euro(0), craftsmenEur: euro(0) } })).toEqual([])
  })
})
