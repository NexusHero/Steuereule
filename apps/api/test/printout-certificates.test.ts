import { expect, it } from 'vitest'
import { asCents } from '@steuereule/core'
import { capitalSection } from '../src/printout/values/capital.js'
import type { PrintoutFacts } from '../src/printout/values/facts.js'

it('prints the two actual certificate shares including a single odd withholding cent', () => {
  const bank = { name: 'West', inhaber: 'A', kapitalertraege: asCents(10100), kapitalertragsteuer: asCents(155),
    sparerPauschbetrag: asCents(0), solidaritaetszuschlag: asCents(0), kirchensteuer: asCents(0) }
  const input = {
    capital: { depot: 'deutscher-broker', kapitalertraege: '202', kapitalertragsteuer: '3.10', sparerPauschbetrag: '0',
      solidaritaetszuschlag: '0', kirchensteuer: '0', certificates: [bank, { ...bank, name: 'Nord', inhaber: 'gemeinsam' }] },
    profile: {}, link: { filingType: 'zusammen' },
  } as unknown as PrintoutFacts
  expect(capitalSection(input).instances?.['anlage-kap']).toMatchObject([
    { 'anlKap.personA': true, 'anlKap.kz210': '152', 'anlKap.kz280': '2,33' },
    { 'anlKap.personB': true, 'anlKap.kz210': '50', 'anlKap.kz280': '0,77' },
  ])
  const odd = ['West', 'Mitte', 'Nord'].map(name => ({ ...bank, name, inhaber: 'gemeinsam' as const,
    kapitalertraege: asCents(100), kapitalertragsteuer: asCents(1) }))
  const capital = { ...input.capital!, kapitalertraege: '3', kapitalertragsteuer: '0.03', certificates: odd }
  expect(capitalSection({ ...input, capital }).instances?.['anlage-kap']).toMatchObject([
    { 'anlKap.personA': true, 'anlKap.kz210': '2', 'anlKap.kz280': '0,02' },
    { 'anlKap.personB': true, 'anlKap.kz210': '1', 'anlKap.kz280': '0,01' },
  ])
  expect(capitalSection({ ...input, link: null }).missing).toEqual(['kapital'])
})
