// The core tariff against a second implementation of the BMF Programmablaufplan, euro by euro. The PAP is the
// official machine algorithm for § 32a EStG (routine UPTAB) and the Solidaritätszuschlag (MSOLZ);
// `__fixtures__/bmf-pap.ts` is a transcription of it, written for this test from the documents named there, in exact
// decimal arithmetic. It is not BMF output: it finds rounding, float and boundary errors, but not a coefficient that
// is wrong in both transcriptions. The literal BMF Steuerrechner values are in bmf-reference.<year>.json
// (reference.test.ts). The PAP's Lohnsteuer part is not transcribed here: the wage tax runs the BMF pseudocode itself
// (wage-tax/generated/, checked in wage-tax/pap-generated.test.ts and wage-tax-reference.test.ts).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PAP_TARIFFS, papIncomeTax, papSoliInCents, papTariff } from './__fixtures__/bmf-pap'
import { incomeTax, soliExemptionLimits, solidaritySurcharge, solidaritySurchargeInCents, splittingTariff } from './tarif'
import { TAX_YEARS, type IncomeTaxYear } from './tax-years'

const YEARS = Object.keys(TAX_YEARS).map(Number) as IncomeTaxYear[]

/** Upper end of the exhaustive range: well into zone 5 (277.826 €). */
const GRUND_MAX = 400_000
/** Joint incomes up to 800.000 €: the half reaches zone 5 too. */
const SPLITTING_MAX = 800_000
/** Every assessment basis up to here covers Freigrenze, Milderungszone and the full 5,5 % for both limits. */
const SOLI_MAX = 120_000

interface Mismatch {
  readonly at: number
  readonly pap: number
  readonly core: number
}

/** Collects at most a handful of mismatches so a failure stays readable. */
function mismatches(from: number, to: number, step: number, pap: (v: number) => number, core: (v: number) => number): Mismatch[] {
  const found: Mismatch[] = []
  for (let v = from; v <= to && found.length < 10; v += step) {
    const p = pap(v)
    const c = core(v)
    if (p !== c) found.push({ at: v, pap: p, core: c })
  }
  return found
}

describe('PAP transcription — covers every supported year', () => {
  it('there is a PAP transcription for each year the core supports, and no other', () => {
    expect(Object.keys(PAP_TARIFFS).map(Number).sort()).toEqual([...YEARS].sort())
  })

  for (const year of YEARS) {
    const pap = PAP_TARIFFS[year]
    it(`${year}: the transcription names its document, URL and routine`, () => {
      expect(pap.source.url).toMatch(/^https:\/\/www\.(bundesfinanzministerium|bmf-steuerrechner)\.de\//)
      expect(pap.source.routine).toMatch(/^UPTAB\d{2}N?$/)
      expect(pap.source.document.length).toBeGreaterThan(20)
    })

    // The oracle must itself agree with the coefficients the core stores; if the two disagree, one
    // of them was transcribed wrongly and the exhaustive comparison below says which values differ.
    it(`${year}: Grundfreibetrag, zone boundaries and SOLZFREI agree with the core`, () => {
      const c = TAX_YEARS[year]
      expect({ gfb: pap.gfb, zone3From: pap.zone3From, zone4From: pap.zone4From, zone5From: pap.zone5From }).toEqual({
        gfb: c.basicAllowance,
        zone3From: c.zone2Upper + 1,
        zone4From: c.zone3Upper + 1,
        zone5From: c.zone4Upper + 1,
      })
      expect(pap.solzFrei).toBe(soliExemptionLimits(year).single)
      expect(2 * pap.solzFrei).toBe(soliExemptionLimits(year).joint)
    })
  }
})

describe('PAP transcription — tarifliche Einkommensteuer, every euro', () => {
  for (const year of YEARS) {
    const pap = PAP_TARIFFS[year]

    it(`${year}: Grundtarif equals UPTAB (KZTAB 1) for every zvE from 0 to ${GRUND_MAX} €`, () => {
      expect(mismatches(0, GRUND_MAX, 1, (z) => papTariff(z, 1, pap), (z) => incomeTax(z, year))).toEqual([])
    })

    it(`${year}: cents in the zvE are dropped the way the PAP drops them`, () => {
      expect(mismatches(0, GRUND_MAX, 997, (z) => papIncomeTax(z + 0.99, 1, pap), (z) => incomeTax(z + 0.99, year))).toEqual([])
    })

    it(`${year}: Splittingtarif equals UPTAB (KZTAB 2) for every joint zvE from 0 to ${SPLITTING_MAX} €`, () => {
      expect(mismatches(0, SPLITTING_MAX, 1, (z) => papIncomeTax(z, 2, pap), (z) => splittingTariff(z, 0, year))).toEqual([])
    })

    it(`${year}: how the joint zvE is split between the spouses does not change the Splittingtarif`, () => {
      expect(
        mismatches(0, SPLITTING_MAX, 1_009, (z) => papIncomeTax(z, 2, pap), (z) => splittingTariff(Math.floor(z * 0.3), z - Math.floor(z * 0.3), year)),
      ).toEqual([])
    })
  }
})

describe('PAP transcription — Solidaritätszuschlag (MSOLZ), every euro of the assessment basis', () => {
  for (const year of YEARS) {
    const pap = PAP_TARIFFS[year]
    const limits = soliExemptionLimits(year)

    it(`${year}: Soli in cents equals MSOLZ for every basis from 0 to ${SOLI_MAX} € (single and joint)`, () => {
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 1, pap), (b) => solidaritySurchargeInCents(b, limits.single))).toEqual([])
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 2, pap), (b) => solidaritySurchargeInCents(b, limits.joint))).toEqual([])
    })

    // The Soli in euros is the same amount as MSOLZ, cents included (§ 4 SolZG): it must never lose them or a
    // cent through a float product such as 0,119 × x.
    it(`${year}: the Soli in euros is MSOLZ in euros for every basis from 0 to ${SOLI_MAX} €`, () => {
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 1, pap) / 100, (b) => solidaritySurcharge(b, limits.single))).toEqual([])
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 2, pap) / 100, (b) => solidaritySurcharge(b, limits.joint))).toEqual([])
    })
  }
})

// The float error this suite found (2023, zone 4): one literal value, worked out from the statute, so the regression
// does not rest on the transcription alone. § 32a Abs. 1 Satz 2 Nr. 4 EStG 2023: 0,42 × 78.069 − 9.972,98 =
// 32.788,98 − 9.972,98 = 22.816,00 €. Before the fix the core returned 22.815 €; the same held at every 50 € up to
// 101.719 € (474 incomes).
it('2023: incomeTax(78.069 €) is 22.816 €, not 22.815 € (zone 4, exact cents)', () => {
  expect(incomeTax(78_069, 2023)).toBe(22_816)
  expect(incomeTax(101_719, 2023)).toBe(Math.floor((101_719 * 42 - 997_298) / 100))
  expect(splittingTariff(156_138, 0, 2023)).toBe(2 * 22_816)
})

// 20,000 distinct joint totals per year. Generate the split in integer cents
// so the reference never adds two rounded floating-point amounts.
it.each(YEARS)('%i: cent splits and surcharge agree with the independent PAP transcription', (year) => {
  const pap = PAP_TARIFFS[year]
  const limits = soliExemptionLimits(year)
  const [offsets] = fc.sample(fc.array(fc.integer({ min: 0, max: 3999 }), { minLength: 20_000, maxLength: 20_000 }), { seed: year, numRuns: 1 })
  for (const [index, offset] of offsets!.entries()) {
    const cents = index * 4000 + offset
    const share = Math.floor(cents * offset / 4000)
    const expected = papIncomeTax(cents / 100, 2, pap)
    const actual = splittingTariff(share / 100, (cents - share) / 100, year)
    if (actual !== expected || solidaritySurchargeInCents(actual, limits.joint) !== papSoliInCents(expected, 2, pap)) {
      throw new Error('PAP mismatch for ' + year + ' at ' + cents + ' cents with first share ' + share)
    }
  }
})
