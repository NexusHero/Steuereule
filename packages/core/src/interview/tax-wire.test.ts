import { describe, expect, it } from 'vitest'
import { taxWire } from './tax-wire'

describe('tax HTTP format', () => {
  const fixtures = [
    ['lstb/lohnsteuer?person=B', { kind: 'erfasst', value: 123.45 }, { kind: 'erfasst', value: { cent: 12345 } }],
    ['lstb', { lohnsteuer: { kind: 'erfasst', value: 0.01 } }, { lohnsteuer: { kind: 'erfasst', value: { cent: 1 } } }],
    ['lstb-zeilen', { wageColumns: { lohnsteuer: 123 }, solidaritaetszuschlag: 12.34 }, { wageColumns: { lohnsteuer: 123 }, solidaritaetszuschlag: { cent: 1234 } }],
    ['interview/antworten', { questionId: 'spenden-betrag', value: '800' }, { questionId: 'spenden-betrag', value: { cent: 80000 } }],
    ['interview', { answers: { 'vorauszahlungen-betrag': '200', tage: '22' } }, { answers: { 'vorauszahlungen-betrag': { cent: 20000 }, tage: '22' } }],
    ['ch-lohnausweis/andere-leistungen', { kind: 'erfasst', value: -7 }, { kind: 'erfasst', value: { rappen: -700 } }],
    ['ch-lohnausweis', { fields: [{ id: 'bruttolohn-total', value: 4000 }] }, { fields: [{ id: 'bruttolohn-total', value: { rappen: 400000 } }] }],
    ['ch-lohnausweis/vorsorge', { krankenkasseChf: 21.01 }, { krankenkasseChf: { rappen: 2101 } }],
    ['ch-lohnausweis/n-gre', { nbuvArbeitgeberProzent: 44.5, familienzulagenChf: 0 }, { nbuvArbeitgeberProzent: 44.5, familienzulagenChf: { rappen: 0 } }],
    ['ch-lohnausweis/wechselkurs', { rate: 1.0405 }, { rate: 1.0405 }],
    ['arbeitsweg', { oneWayKm: 20, workEquipmentEur: 100 }, { oneWayKm: 20, workEquipmentEur: { cent: 10000 } }],
    ['kinder/id', { healthBasicEur: '300' }, { healthBasicEur: { cent: 30000 } }],
    ['kinder', { childBenefitSum: 250, kinder: [{ childcareEur: '400' }] }, { childBenefitSum: { cent: 25000 }, kinder: [{ childcareEur: { cent: 40000 } }] }],
    ['rente/jahresbetrag', { rentenbeginnJahr: { kind: 'erfasst', value: 2020 } }, { rentenbeginnJahr: { kind: 'erfasst', value: 2020 } }],
    ['vermietung/objekte/id/mieteinnahmen', { properties: [{ baujahr: { kind: 'erfasst', value: 2001 } }] }, { properties: [{ baujahr: { kind: 'erfasst', value: 2001 } }] }],
    ['rente/rentenbeginnJahr', { value: 2020 }, { value: 2020 }],
    ['rente/jahresbetrag', { value: 24000 }, { value: { cent: 2400000 } }],
    ['kapital/kapitalertraege', { value: 51 }, { value: { cent: 5100 } }],
    ['kapital/kapitalertragsteuer', { kind: 'erfasst', value: 123.45 }, { kind: 'erfasst', value: { cent: 12345 } }],
    ['kapital/solidaritaetszuschlag', { kind: 'erfasst', value: 0.01 }, { kind: 'erfasst', value: { cent: 1 } }],
    ['kapital/kirchensteuer', { kind: 'erfasst', value: 123 }, { kind: 'erfasst', value: { cent: 12300 } }],
    ['vermietung/objekte/id/adresse', { schuldzinsen: '15', anteilA: '50', erhaltungsaufwand: [{ betrag: 50 }] }, { schuldzinsen: { cent: 1500 }, anteilA: '50', erhaltungsaufwand: [{ betrag: { cent: 5000 } }] }],
    ['vorauszahlungen', { amountsEur: [12, null, 0, 3] }, { amountsEur: [{ cent: 1200 }, null, { cent: 0 }, { cent: 300 }] }],
    ['bescheid/feld/erstattung', { value: -1 }, { value: { cent: -100 } }],
    ['steuerschaetzung', { result: { from: -0.01, to: 0.09 }, laterAmounts: 3 }, { result: { from: { cent: -1 }, to: { cent: 9 } }, laterAmounts: 3 }],
    ['bestaetigung', { screen: 'lstb', field: 'lohnsteuer', value: '11.21', proposal: { value: '20' } }, { screen: 'lstb', field: 'lohnsteuer', value: { cent: 1121 }, proposal: { value: { cent: 2000 } } }],
    ['advisor/session', { screen: 'lstb', field: 'sozialversicherung', newValue: '' }, { screen: 'lstb', field: 'sozialversicherung', newValue: '' }],
    ['advisor/session', { screen: 'chLohnausweis', field: 'krankenkasseChf', newValue: '50.01' }, { screen: 'chLohnausweis', field: 'krankenkasseChf', newValue: { rappen: 5001 } }],
  ] as const

  it.each(fixtures)('round trips %s', (suffix, domain, wire) => {
    const url = '/v1/steuerjahre/2025/' + suffix
    const original = JSON.stringify(domain)
    expect(taxWire.encode(url, domain)).toEqual(wire)
    expect(taxWire.decode(url, wire)).toEqual(domain)
    const canonical = taxWire.fromRequest(url, wire, true)
    expect(taxWire.fromRequest(url, domain, false)).toEqual(canonical)
    expect(taxWire.toResponse(url, canonical, false)).toEqual(domain)
    expect(taxWire.toResponse(url, canonical, true)).toEqual(wire)
    expect(JSON.stringify(domain)).toBe(original)
  })

  it('refuses floats, wrong or duplicated units and bare legacy amounts on the new contract', () => {
    for (const value of [1.01, 100, '100', { cent: 0.01 }, { rappen: 100 }, { cent: 100, rappen: 100 }, { cent: Number.MAX_SAFE_INTEGER + 1 }]) {
      expect(() => taxWire.decode('/v1/steuerjahre/2024/lstb/lohnsteuer', { kind: 'erfasst', value })).toThrow()
    }
    expect(taxWire.applies('/v1/steuerjahre/2025/ausdruck/werte')).toBe(false)
    expect(taxWire.applies('/v1/steuerjahre/2025/selbststaendig/bank')).toBe(true)
  })
})

it('distinguishes figures from history sections and preserves percentage ranges and exchange rates', () => {
  const values = {
    years: [{ werbungskosten: { beide: { total: { value: 1300, delta: { absolute: 50, percent: 4 } } } },
      netto: { nettoQuote: { value: 73.1234 }, exchangeRates: [{ rate: 1.0405 }] } }],
    prepayments: { years: [{ prepayments: 750 }], averageBackPayment: 13 },
  }
  const wire = taxWire.encode('/v1/verlauf', values)
  expect(wire).toEqual({
    years: [{ werbungskosten: { beide: { total: { value: { cent: 130000 }, delta: { absolute: { cent: 5000 }, percent: 4 } } } },
      netto: values.years[0]!.netto }],
    prepayments: { years: [{ prepayments: { cent: 75000 } }], averageBackPayment: { cent: 1300 } },
  })
  expect(taxWire.decode('/v1/verlauf', wire)).toEqual(values)
})

it.each([
  ['kapital', 'kapitalertragsteuer', '300.33', { cent: 30033 }],
  ['chLohnausweis', 'krankenkasseChf', '4000', { rappen: 400000 }],
] as const)('keeps the previous amount of an applied %s draft in the same unit as its baseline', (screen, field, previousValue, expected) => {
  const action = { screen, field, previousValue, status: 'applied' }
  const tagged = { ...action, previousValue: expected }
  const stored = { action: { ...action, previousValue: Object.values(expected)[0] } }
  expect(taxWire.readAdvisorMeta({ action }, false)).toEqual(stored)
  // Older encrypted ad1 rows still contain raw field text here.
  expect(taxWire.readAdvisorMeta({ action }, true)).toEqual(stored)
  expect(taxWire.readAdvisorMeta({ action: tagged }, true)).toEqual(stored)
  expect(taxWire.writeAdvisorMeta(stored, true)).toEqual({ action: tagged })
  expect(taxWire.writeAdvisorMeta(stored, false)).toEqual({ action })
  expect(taxWire.advisorMeta(action, true)).toEqual(tagged)
  expect(taxWire.advisorMeta(tagged, false)).toEqual(action)
  expect(() => taxWire.readAdvisorMeta({ action: { ...action, previousValue: 'cent' in expected ? { rappen: 1 } : { cent: 1 } } }, true)).toThrow()
})

it('ignores the display text of cards and tags each raw baseline and undo entry', () => {
  const card = { screen: 'interview', field: 'spenden-betrag', previousValue: 'ancien montant CHF 250', expectedPreviousValue: '250.01', newValue: '100',
    undoSnapshot: [
      { key: 'interview.spenden', previousValue: 'Nein', appliedValue: 'Ja' },
      { key: 'chLohnausweis.krankenkasseChf', previousValue: '1.23', appliedValue: '2' },
    ] }
  const wire = taxWire.advisorMeta(card, true) as Record<string, unknown>
  expect(wire).toMatchObject({ previousValue: card.previousValue, expectedPreviousValue: { cent: 25001 }, newValue: { cent: 10000 },
    undoSnapshot: [card.undoSnapshot[0], { previousValue: { rappen: 123 }, appliedValue: { rappen: 200 } }] })
  expect(taxWire.advisorMeta(wire, false)).toEqual(card)
  expect(taxWire.advisorMeta({ ...wire, previousValue: { cent: 25000 } }, false)).toEqual({ ...card, previousValue: '250' })
  expect(() => taxWire.advisorMeta({ ...card, expectedPreviousValue: '250 CHF' }, true)).toThrow()
})

it('tags the partner income query in cents without changing rates or other routes', () => {
  const url = '/v1/steuerjahre/2025/veranlagungsartenvergleich?'
  expect(taxWire.requestUrl(url + 'verheiratet=true&zveB=20000&kirchensteuerFaktor=0.08'))
    .toBe(url + 'verheiratet=true&kirchensteuerFaktor=0.08&zveBCent=2000000')
  expect(taxWire.encode(url, { uncertainty: { kind: 'bestimmt', upperLimit: 10 } }))
    .toEqual({ uncertainty: { kind: 'bestimmt', upperLimit: { cent: 1000 } } })
  expect(taxWire.requestUrl(url + 'zveB=0')).toBe(url + 'zveBCent=0')
  for (const invalid of ['zveB=0.01', 'zveB=-1', 'zveB=2&zveB=2', 'zveB=2&zveBCent=2']) {
    expect(() => taxWire.requestUrl(url + invalid)).toThrow()
  }
})

it('keeps wage provenance as text even beside gross wages and sends both query amounts as cents', () => {
  const url = '/v1/steuerjahre/2025/steuerklassenvergleich'
  const source = { grossA: 'lstb', grossB: 'eingabe' }
  const input = { source, prefill: { grossA: 60000, grossB: null } }
  const wire = { source, prefill: { grossA: { cent: 6000000 }, grossB: null } }
  expect(taxWire.encode(url, input)).toEqual(wire)
  expect(taxWire.decode(url, wire)).toEqual(input)
  expect(taxWire.requestUrl(url + '?bruttoA=60000.01&bruttoB=25000&kirchensteuerA=0.08'))
    .toBe(url + '?kirchensteuerA=0.08&bruttoACent=6000001&bruttoBCent=2500000')
})

it('takes the unit of reported and confirmed prefill values from the same provenance key', () => {
  const url = '/v1/steuerjahre/2025/belegabruf'
  const plain = { meldungen: [{ felder: [{ key: 'lstb.lohnsteuer', wert: '81.27' }] }],
    abweichungen: [{ key: 'chLohnausweis.krankenkasseChf', gemeldet: '503.11', eingetragen: '502.99' }] }
  const wire = { meldungen: [{ felder: [{ key: 'lstb.lohnsteuer', wert: { cent: 8127 } }] }],
    abweichungen: [{ key: 'chLohnausweis.krankenkasseChf', gemeldet: { rappen: 50311 }, eingetragen: { rappen: 50299 } }] }
  expect(taxWire.encode(url, plain)).toEqual(wire)
  expect(taxWire.decode(url, wire)).toEqual(plain)
})

it('negotiates reassigned receipts, late fees and payroll without scaling native cents or employee counts', () => {
  const business = '/v1/steuerjahre/2025/selbststaendig/'
  expect(taxWire.encode('/v1/belege/abc/inhaber', { parse: { parsed: { amountEur: 1234.01 } } }))
    .toEqual({ parse: { parsed: { amountEur: { cent: 123401 } } } })
  expect(taxWire.encode('/v1/steuerjahre/2025/fristen', { lateFilingSurcharge: { minimumRateEur: 25, percentPerMonth: 0.25 } }))
    .toEqual({ lateFilingSurcharge: { minimumRateEur: { cent: 2500 }, percentPerMonth: 0.25 } })
  const payroll = { grossEur: 1234.01, month: 8, wageTaxReturns: [{ kennzahlen: { 86: 4, 90: 2, 42: 55.01 } }] }
  const wire = taxWire.encode(business + 'lohn', payroll)
  expect(wire).toEqual({ grossEur: { cent: 123401 }, month: 8, wageTaxReturns: [{ kennzahlen: { 86: 4, 90: 2, 42: { cent: 5501 } } }] })
  expect(taxWire.decode(business + 'lohn', wire)).toEqual(payroll)
  expect(taxWire.encode(business + 'umsatzsteuer', { periods: [{ kennzahlen: { 86: 4 } }] }))
    .toEqual({ periods: [{ kennzahlen: { 86: { cent: 400 } } }] })
  expect(taxWire.encode(business + 'anlagen', { acquisitionCostCents: 123401 })).toEqual({ acquisitionCostCents: 123401 })
  expect(() => taxWire.decode(business + 'lohn', { grossEur: 123401 })).toThrow()
})

it('passes the full safe integer range directly through tagged input and output', () => {
  const url = '/v1/steuerjahre/2025/lstb/lohnsteuer'
  const value = Number.MAX_SAFE_INTEGER
  const body = { kind: 'erfasst', value: { cent: value } }
  const internal = taxWire.fromRequest(url, body, true)
  expect(internal).toEqual({ kind: 'erfasst', value })
  expect(taxWire.toResponse(url, internal, true)).toEqual(body)
  for (const invalid of [123, { rappen: 5 }, { cent: 1.1 }, { cent: value + 1 }, { cent: 2, rappen: 2 }]) {
    expect(() => taxWire.fromRequest(url, { value: invalid }, true)).toThrow()
  }
  expect(() => taxWire.fromRequest(url, { value: '1.23' }, false)).toThrow()
  expect(() => taxWire.toResponse(url, { value: 12.34 }, true)).toThrow()
})

it('tags monetary receipt decisions and keeps date, label and legacy text intact', () => {
  const values = {pendingFields:[
    {screen:'interview',field:'spenden-betrag',value:'25.01',prior:'20',label:'25,01 €'},
    {screen:'chLohnausweis',field:'bruttolohn-total',value:'1234.56',prior:null},
    {screen:'interview',field:'job',value:'Rente',prior:'Angestellt'},
  ],filledFields:[{screen:'interview',field:'spenden-betrag',value:'100'}],date:'2025-03-03'}
  const review = '/v1/belege/prueffelder/2025'
  const facts = taxWire.toResponse(review, [values], true)
  expect(facts).toMatchObject([{ filledFields: [{ value: { cent: 10000 } }], pendingFields: [{ value: { cent: 2501 } }, { value: { rappen: 123456 } }, { value: 'Rente' }] }])
  expect(taxWire.decode(review, facts)).toEqual([values])
  for (const url of ['/v1/belege?jahr=2025','/v1/belege/upload','/v1/belege/one/zuordnung']) {
    expect(taxWire.applies(url)).toBe(true)
    const tagged = taxWire.toResponse(url, values, true)
    expect(tagged).toMatchObject({pendingFields:[
      {value:{cent:2501},prior:{cent:2000},label:'25,01 €'},
      {value:{rappen:123456},prior:null},
      {value:'Rente',prior:'Angestellt'},
    ],filledFields:[{value:{cent:10000}}]})
    expect(taxWire.decode(url,tagged)).toEqual(values)
    expect(taxWire.toResponse(url,values,false)).toEqual(values)
  }
})
