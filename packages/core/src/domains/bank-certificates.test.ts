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

it('splits the combined joint holdings once per field, without sharing either owner’s individual amounts', () => {
  const joint = ['West', 'Nord', 'Ost'].map(name => ({
    ...row, name, inhaber: 'gemeinsam' as const, kapitalertraege: asCents(100), sparerPauschbetrag: asCents(100),
    kapitalertragsteuer: asCents(1), solidaritaetszuschlag: asCents(1), kirchensteuer: asCents(1),
  }))
  const sums = aggregateCertificates(joint)!
  expect(sums.A).toEqual({ kapitalertraege: 200, sparerPauschbetrag: 200, kapitalertragsteuer: 2, solidaritaetszuschlag: 2, kirchensteuer: 2 })
  expect(sums.B).toEqual({ kapitalertraege: 100, sparerPauschbetrag: 100, kapitalertragsteuer: 1, solidaritaetszuschlag: 1, kirchensteuer: 1 })
  const ownB = { ...row, name: 'Mitte', inhaber: 'B' as const }
  const mixed = aggregateCertificates([row, ...joint, ownB])!
  expect(mixed.A).toMatchObject({ kapitalertraege: 10300, kapitalertragsteuer: 125 })
  expect(mixed.B).toMatchObject({ kapitalertraege: 10200, kapitalertragsteuer: 124 })
  expect(aggregateCertificates([ownB, joint[2]!, joint[0]!, joint[1]!, row])).toEqual(mixed)
})

it('rejects duplicate identifiers, negative amounts, fractions of cents and incomplete whole euros', () => {
  for (const change of [{ name: ' SÜD ' }, { name: ' ' }, { name: 'x', kapitalertragsteuer: -1 }, { name: 'y', solidaritaetszuschlag: 1.2 }, { name: 'z', kapitalertraege: 999 }]) {
    expect(aggregateCertificates([row, { ...row, ...change } as typeof row])).toBeNull()
  }
})
