import { describe, expect, it } from 'vitest'
import { readComparison, compareReturns } from './return-comparison'

describe('third-party comparison', () => {
  it('explains a hidden payment delta even when the totals agree, retaining source pages and missing values', () => {
    const source = readComparison(['Steuerberechnung 2025\nEinkommensteuer 12.000,00', 'Vorauszahlungen 4.000,45\nNachzahlung 0,00'], 2025, 'einzel')
    expect(source.kind).toBe('ready')
    if (source.kind !== 'ready') return
    const previous = readComparison(['Bescheid für 2025\nVorauszahlungen 3.000,45\nNachzahlung 0,00'], 2025, 'einzel')
    if (previous.kind !== 'ready') throw new Error(previous.kind)
    const result = compareReturns([previous.values, source.values, {}])
    expect(result[0]).toMatchObject({ field: 'vorauszahlungen', changed: true, amounts: [300045, 400045, null] })
    expect(source.values.vorauszahlungen?.page).toBe(2)
    expect(source.values.festgesetzteSteuer?.amount).toBe(1200000)
    expect(source.values.erstattung?.amount).toBe(0)
  })
  it('reads a wrapped heading and refuses mixed years even with OCR spacing', () => {
    const report = 'Bescheid\nfür das Jahr: 2025\nVorauszahlungen 456,20'
    expect(readComparison([report], 2025, 'einzel')).toMatchObject({ kind: 'ready', values: { vorauszahlungen: { amount: 45620 } } })
    expect(readComparison([report, 'Steuerjahr\t–\t2024'], 2025, 'einzel').kind).toBe('year')
  })

  it('keeps years, separate returns and ambiguous rows apart', () => {
    expect(readComparison(['Bescheid für 2024'], 2025, 'einzel').kind).toBe('year')
    expect(readComparison(['Steuerberechnung 2025\nZusammenveranlagung'], 2025, 'einzel').kind).toBe('people')
    expect(readComparison(['Steuerberechnung 2025\nVorauszahlungen 1.500\nVorauszahlungen 1.700'], 2025, 'einzel').kind).toBe('ambiguous')
    expect(readComparison(['Nachzahlung 130,75'], 2025, 'einzel').kind).toBe('year')
  })
})
