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

  it('keeps spaced labels and EUR suffixes, rejecting stray punctuation and other currencies', () => {
    const line = (text: string) => readComparison(['Steuerberechnung 2025\n' + text], 2025, 'einzel')
    for (const text of [' Vorauszahlungen\t :   1.230,45 EUR  ', 'Vorauszahlungen:1230,45€', 'Vorauszahlungen 1230,45']) {
      expect(line(text)).toMatchObject({ kind: 'ready', values: { vorauszahlungen: { amount: 123045 } } })
    }
    for (const text of ['Vorauszahlungen::1230,45', 'Vorauszahlungen 1230,45 CHF', 'Vorauszahlungen 1230,45 EUR!']) {
      expect(line(text).kind).toBe('empty')
    }
  })

  it('separates withheld wage tax from total tax credits, including the official label on another page', () => {
    const first = 'Einkommensteuerbescheid für 2025\nZusammenveranlagung\nEinkommensteuer 12.345'
    for (const label of ['Lohnsteuer', 'Steuerabzug vom Lohn']) {
      const source = readComparison([first + '\n' + label + ' 8.000', 'Anrechenbare Steuern 8.640'], 2025, 'zusammen')
      expect(source).toMatchObject({ kind: 'ready', values: {
        festgesetzteSteuer: { amount: 1234500, page: 1 },
        lohnsteuer: { amount: 800000, page: 1 },
        anrechnung: { amount: 864000, page: 2 },
      } })
      if (source.kind === 'ready') expect(compareReturns([source.values, {}, {}]).map(r => r.field)).toContain('lohnsteuer')
    }
    expect(readComparison([first + '\nAnrechenbare Steuern 8.640\nLohnsteuer 8.000'], 2025, 'zusammen')).toMatchObject({
      kind: 'ready', values: { lohnsteuer: { amount: 800000 }, anrechnung: { amount: 864000 } },
    })
    expect(readComparison([first, 'Anrechenbare Steuern 8.640\nAnrechenbare Steuern 8.641'], 2025, 'zusammen').kind).toBe('ambiguous')
  })

  it('distinguishes headings, non-euro amounts and contradictory rows on the same page', () => {
    const read = (text: string) => readComparison(['Einkommensteuer 2025\n' + text], 2025, 'einzel')
    for (const text of ['', 'Erstattung 123,45 USD', 'Erstattung $123,45', 'Erstattung 100 GBP', 'Erstattung 123,45 CHF']) {
      expect(read(text).kind).toBe('empty')
    }
    expect(read('Erstattung 120\nErstattung 150').kind).toBe('ambiguous')
    expect(read('Erstattung 120\nErstattung 120').kind).toBe('ready')
    expect(read('Einkommensteuer 2.025,00 EUR')).toMatchObject({ kind: 'ready', values: { festgesetzteSteuer: { amount: 202500 } } })
  })

  it('keeps person headings across pages and rejects contradictory columns', () => {
    const first = 'Steuerjahr 2025\nPerson B\nBruttoarbeitslohn 40.000'
    const result = readComparison([first, 'Arbeitsmittel 200\nPerson A\nBruttoarbeitslohn 35.000'], 2025, 'zusammen')
    expect(result).toEqual({ kind: 'ready', values: {
      bruttoarbeitslohnB: { amount: 4000000, page: 1 }, arbeitsmittelB: { amount: 20000, page: 2 },
      bruttoarbeitslohnA: { amount: 3500000, page: 2 },
    } })
    expect(readComparison([first + ' 30.000'], 2025, 'zusammen').kind).toBe('ambiguous')
  })

  it('keeps years, separate returns and ambiguous rows apart', () => {
    expect(readComparison(['Bescheid für 2024'], 2025, 'einzel').kind).toBe('year')
    expect(readComparison(['Steuerberechnung 2025\nZusammenveranlagung'], 2025, 'einzel').kind).toBe('people')
    expect(readComparison(['Steuerberechnung 2025\nVorauszahlungen 1.500\nVorauszahlungen 1.700'], 2025, 'einzel').kind).toBe('ambiguous')
    expect(readComparison(['Nachzahlung 130,75'], 2025, 'einzel').kind).toBe('year')
  })
})

it('stops at a new advance assessment and refuses a partner in a single return', () => {
  const page = 'Einkommensteuerbescheid 2025\nErstattung 100,00 EUR\nFestsetzung der Vorauszahlungen für 2026'
  const result = readComparison([page,'Vorauszahlungen 600,00 EUR'],2025,'einzel')
  expect(result.kind).toBe('ready')
  if (result.kind === 'ready') expect(result.values.vorauszahlungen).toBeUndefined()
  expect(readComparison(['Bescheid 2025\nPerson B\nBruttoarbeitslohn 36000'],2025,'einzel').kind).toBe('people')
})

it('ignores percentage rows and resumes at a new settlement explicitly labelled with the selected year', () => {
  const read = (text:string) => readComparison(['Steuerjahr 2025\n'+text],2025,'einzel')
  expect(read('Erstattung 50 %').kind).toBe('empty')
  expect(read('Vorauszahlungen für 2026\nVorauszahlungen 600,00 EUR\nAbrechnung 2025\nErstattung 50 EUR')).toEqual({
    kind:'ready',values:{erstattung:{amount:5000,page:1}},
  })
})
