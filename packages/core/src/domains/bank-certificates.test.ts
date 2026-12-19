import { expect, it } from 'vitest'
import { asCents } from '../common/cents'
import { aggregateCertificates } from './bank-certificates'

const row = { name: 'Süd', inhaber: 'A' as const, kapitalertraege: asCents(10100), sparerPauschbetrag: asCents(0),
  kapitalertragsteuer: asCents(123), solidaritaetszuschlag: asCents(10), kirchensteuer: asCents(0) }

it('retains the odd cent and odd whole euro once across three different owners', () => {
  const b = { ...row, name: 'Nord', inhaber: 'B' as const, kapitalertragsteuer: asCents(124) }
  const both = { ...row, name: 'West', inhaber: 'gemeinsam' as const }
  const sums = aggregateCertificates([row, b, both])!
  expect(sums.total).toMatchObject({ kapitalertraege: 30300, kapitalertragsteuer: 370 })
  expect(sums.A).toMatchObject({ kapitalertraege: 15200, kapitalertragsteuer: 185 })
  expect(sums.B).toMatchObject({ kapitalertraege: 15100, kapitalertragsteuer: 185 })
  expect(aggregateCertificates([b])?.A).toBeNull()
  expect(aggregateCertificates([])?.B).toBeNull()
})

it('rejects duplicate identifiers, negative amounts, fractions of cents and incomplete whole euros', () => {
  for (const change of [{ name: ' SÜD ' }, { name: ' ' }, { name: 'x', kapitalertragsteuer: -1 }, { name: 'y', solidaritaetszuschlag: 1.2 }, { name: 'z', kapitalertraege: 999 }]) {
    expect(aggregateCertificates([row, { ...row, ...change } as typeof row])).toBeNull()
  }
})
