import { centsFromEuro } from '@steuereule/core'
// What the couple's estimate takes from the capital record (ADR-0054): the income above the Sparer-Pauschbetrag,
// whose depot it is, and the taxes the bank withheld, the church tax apart from the rest.
import { describe, expect, it } from 'vitest'
import { flatRateCapital } from '../src/tax-estimate/tax-estimate.service.js'

const record = { kapitalertraege: centsFromEuro(9600), kapitalertragsteuer: centsFromEuro(1862), solidaritaetszuschlag: centsFromEuro(102), kirchensteuer: centsFromEuro(148) }

describe('capital record for the couple estimate', () => {
  it('uses the individual spouse shares, transferring unused allowance only once', () => {
    const bank = { ...record, name: 'West', inhaber: 'A' as const, sparerPauschbetrag: centsFromEuro(0) }
    const split = (b: number) => flatRateCapital({ ...record, certificates: [
      { ...bank, kapitalertraege: centsFromEuro(9600 - b) },
      { ...bank, name: 'Nord', inhaber: 'B', kapitalertraege: centsFromEuro(b) },
    ] }, 2025).incomeOfBEur
    expect(split(0)).toBe(0)
    expect(split(1200)).toBe(20000)
    expect(split(9100)).toBe(760000)
  })

  it('counts the depot as A’s unless the record says otherwise', () => {
    // 9.600 € less the joint Sparer-Pauschbetrag of 2.000 € (2025).
    expect(flatRateCapital(record, 2025)).toEqual({ incomeEur: 760_000, withheldEur: 196_400, incomeOfBEur: 0, churchTaxWithheldEur: 14_800 })
    expect(flatRateCapital({ ...record, inhaber: 'A' }, 2025).incomeOfBEur).toBe(0)
  })

  it('gives B all of an own depot and half of a joint one', () => {
    expect(flatRateCapital({ ...record, inhaber: 'B' }, 2025).incomeOfBEur).toBe(760_000)
    expect(flatRateCapital({ ...record, inhaber: 'gemeinsam' }, 2025).incomeOfBEur).toBe(380_000)
  })

  it('is empty without a record', () => {
    expect(flatRateCapital(null, 2025)).toEqual({ incomeEur: 0, withheldEur: 0, incomeOfBEur: 0, churchTaxWithheldEur: 0 })
  })
})
