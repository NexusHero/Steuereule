// The core tariff against the BMF Programmablaufplan, euro by euro. The PAP is the official machine
// algorithm for § 32a EStG (routine UPTAB) and the Solidaritätszuschlag (MSOLZ); `__fixtures__/bmf-pap.ts`
// transcribes it from the documents named there, in exact decimal arithmetic. Because the PAP is an
// algorithm, not a table, the reference values are generated for every whole euro instead of a sample.
import { describe, expect, it } from 'vitest'
import { PAP_TARIFFS, papIncomeTax, papSoliInCents, papTariff } from './__fixtures__/bmf-pap'
import { TAX_YEARS, incomeTax, soliExemptionLimits, solidaritaetszuschlag, solidaritaetszuschlagInCents, splittingTariff, type IncomeTaxYear } from './tarif'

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

describe('BMF Programmablaufplan — the PAP oracle covers every supported year', () => {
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

describe('BMF Programmablaufplan — tarifliche Einkommensteuer, every euro', () => {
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

describe('BMF Programmablaufplan — Solidaritätszuschlag (MSOLZ), every euro of the assessment basis', () => {
  for (const year of YEARS) {
    const pap = PAP_TARIFFS[year]
    const limits = soliExemptionLimits(year)

    it(`${year}: Soli in cents equals MSOLZ for every basis from 0 to ${SOLI_MAX} € (single and joint)`, () => {
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 1, pap), (b) => solidaritaetszuschlagInCents(b, limits.single))).toEqual([])
      expect(mismatches(0, SOLI_MAX, 1, (b) => papSoliInCents(b, 2, pap), (b) => solidaritaetszuschlagInCents(b, limits.joint))).toEqual([])
    })

    // The euro-based estimate rounds the cent amount down to whole euros; it must never round a
    // whole-euro Soli one euro too low through a float product such as 0,119 × x.
    it(`${year}: the whole-euro Soli is the MSOLZ cents rounded down to euros for every basis from 0 to ${SOLI_MAX} €`, () => {
      expect(mismatches(0, SOLI_MAX, 1, (b) => Math.floor(papSoliInCents(b, 1, pap) / 100), (b) => solidaritaetszuschlag(b, limits.single))).toEqual([])
      expect(mismatches(0, SOLI_MAX, 1, (b) => Math.floor(papSoliInCents(b, 2, pap) / 100), (b) => solidaritaetszuschlag(b, limits.joint))).toEqual([])
    })
  }
})
