import { centsFromEuro as eur } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../math/tarif'
import { coupleComparison } from './couple-comparison'

// ADR-0099 §6 — Paare: for every Bescheid year of a couple, what the Veranlagungsart brought, in both
// directions. Exact only for two single returns; a joint Bescheid is split by the filed facts, „etwa“.

const filedJoint = {
  bruttoarbeitslohnA: eur(54_900),
  werbungskostenA: eur(2_960),
  bruttoarbeitslohnB: eur(39_000),
  werbungskostenB: eur(1_930),
  vorsorgeaufwand: eur(17_968),
  sonderausgaben: eur(72),
}

describe('coupleComparison', () => {
  it('compares two single returns exactly on the assessed zvE', () => {
    const result = coupleComparison({ year: 2022, filedAs: 'einzel', zveA: eur(36_000), zveB: eur(26_000), progressionClause: { kind: 'keine' } })
    const single = eur(incomeTax(36_000, 2022) + incomeTax(26_000, 2022))
    const joint = eur(splittingTariff(36_000, 26_000, 2022))
    expect(result).toMatchObject({ status: 'gerechnet', filedAs: 'einzel', approximate: false, singleTax: single, jointTax: joint, jointSaving: single - joint, jointSavingRange: null })
  })

  it('splits a joint Bescheid by the filed facts and says it is approximate', () => {
    const result = coupleComparison({ year: 2024, filedAs: 'zusammen', zvE: eur(71_271), split: filedJoint, progressionClause: { kind: 'keine' } })
    expect(result.status).toBe('gerechnet')
    if (result.status !== 'gerechnet') return
    expect(result.approximate).toBe(true)
    // Computed by hand, not with the tariff function of this package.
    //
    // Income per person (§ 9a Satz 1 Nr. 1 Buchst. a EStG 2024: 1.230 €, both have higher Werbungskosten):
    //   A 54.900 − 2.960 = 51.940 €, B 39.000 − 1.930 = 37.070 €; share of A = 51.940 / 89.010 = 0,583530.
    // Deductions to attribute: 17.968 + 72 = 18.040 €.
    //
    // Split 1 (deductions in proportion to the income): zvE A = 71.271 × 51.940 / 89.010 = 41.588,76 → 41.589 €,
    //   zvE B = 71.271 − 41.589 = 29.682 €.
    // Split 2 (deductions halved): zvE A = (71.271 + 18.040) × 51.940 / 89.010 − 9.020 = 43.095,64 → 43.096 €,
    //   zvE B = 71.271 − 43.096 = 28.175 €.
    //
    // § 32a Abs. 1 Satz 2 Nr. 3 EStG 2024 (Gesetz zur steuerlichen Freistellung des Existenzminimums 2024):
    //   (181,19 · z + 2.397) · z + 991,21 with z = (zvE − 17.005) / 10.000, rounded down to the euro (Satz 6).
    //   41.589 €: z = 2,4584 → (445,4375 + 2.397) · 2,4584 + 991,21 = 7.979,06 → 7.979 €
    //   29.682 €: z = 1,2677 → (229,6946 + 2.397) · 1,2677 + 991,21 = 4.321,07 → 4.321 €
    //   43.096 €: z = 2,6091 → (472,7428 + 2.397) · 2,6091 + 991,21 = 8.478,66 → 8.478 €
    //   28.175 €: z = 1,1170 → (202,3892 + 2.397) · 1,1170 + 991,21 = 3.894,73 → 3.894 €
    // § 32a Abs. 5 EStG: twice the tax on half of 71.271 € = 35.635,50 €:
    //   z = 1,86305 → (337,5660 + 2.397) · 1,86305 + 991,21 = 6.085,84 → 6.085 €, twice = 12.170 €.
    // No Soli: every amount is below the Freigrenze of 2024 (§ 3 Abs. 3 SolZG: 18.130 € / 36.260 €).
    //
    // Split 1 is the central value: 7.979 + 4.321 = 12.300 €, saving 12.300 − 12.170 = 130 €.
    // Split 2: 8.478 + 3.894 = 12.372 €, saving 202 €. The range spans both.
    expect(result.singleTax).toBe(eur(12_300))
    expect(result.jointTax).toBe(eur(12_170))
    expect(result.jointSaving).toBe(eur(130))
    expect(result.jointSavingRange).toEqual({ from: eur(130), to: eur(202) })
  })

  it('is open without a split of the joint Bescheid', () => {
    expect(coupleComparison({ year: 2024, filedAs: 'zusammen', zvE: eur(71_271), split: null, progressionClause: { kind: 'keine' } })).toEqual({ year: 2024, status: 'unvollstaendig', missing: ['aufteilung'] })
  })

  it('is open without the assessed zvE', () => {
    expect(coupleComparison({ year: 2022, filedAs: 'einzel', zveA: eur(36_000), zveB: undefined, progressionClause: { kind: 'keine' } })).toEqual({ year: 2022, status: 'unvollstaendig', missing: ['personB.zuVersteuerndesEinkommen'] })
  })

  it('says so for a year without a tariff', () => {
    expect(coupleComparison({ year: 2021, filedAs: 'einzel', zveA: eur(36_000), zveB: eur(26_000), progressionClause: { kind: 'keine' } })).toEqual({ year: 2021, status: 'tarif-fehlt' })
  })
})
