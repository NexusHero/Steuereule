import { asCents } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { backgroundRetrievalDue, expectedLetterOn, prefillPlan, prefillYears, reportDeviations, type TaxOfficeReport } from './prefill'

const base = { taxYear: 2025, sender: 'Muster GmbH', reportedOn: '2026-02-20', version: 1 } as const

const lstb: TaxOfficeReport = {
  ...base,
  id: 'l1',
  kind: 'lohnsteuerbescheinigung',
  amounts: { bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(620000), solidaritaetszuschlag: asCents(0), rvArbeitnehmer: asCents(446400), kvArbeitnehmer: asCents(391200) },
}

describe('prefillPlan — which mask field a report fills (ADR-0121 rule 2)', () => {
  it('maps the wage-tax certificate onto the LStB mask, line by line', () => {
    expect(prefillPlan([lstb], 2025)).toEqual({
      values: [
        { key: 'lstb.bruttoarbeitslohn', value: asCents(4800000), reportId: 'l1' },
        { key: 'lstb.lohnsteuer', value: asCents(620000), reportId: 'l1' },
        { key: 'lstb.solidaritaetszuschlag', value: asCents(0), reportId: 'l1' },
        { key: 'lstb.rvArbeitnehmer', value: asCents(446400), reportId: 'l1' },
        { key: 'lstb.kvArbeitnehmer', value: asCents(391200), reportId: 'l1' },
      ],
      notTakenOver: [],
    })
  })

  it('maps the pension report onto the Rente mask', () => {
    const pension: TaxOfficeReport = { ...base, id: 'r1', kind: 'rentenbezugsmitteilung', pensionKind: 'GesetzlicheRente', annualAmount: asCents(1680000), startYear: 2019 }
    expect(prefillPlan([pension], 2025).values).toEqual([
      { key: 'rente.rentenart', value: 'GesetzlicheRente', reportId: 'r1' },
      { key: 'rente.jahresbetrag', value: asCents(1680000), reportId: 'r1' },
      { key: 'rente.rentenbeginnJahr', value: '2019', reportId: 'r1' },
    ])
  })

  it('maps health and care insurance and Riester onto the interview, with the question that opens them', () => {
    const insurance: TaxOfficeReport = { ...base, id: 'k1', kind: 'kranken-pflegeversicherung', basicHealth: asCents(540000), care: asCents(110000) }
    const riester: TaxOfficeReport = { ...base, id: 'a1', kind: 'altersvorsorgevertrag', contribution: asCents(210000) }
    expect(prefillPlan([insurance, riester], 2025).values).toEqual([
      { key: 'interview.kv-pv', value: 'Ja', reportId: 'k1' },
      { key: 'interview.kv-pv-betrag', value: asCents(540000), reportId: 'k1' },
      { key: 'interview.pv-betrag', value: asCents(110000), reportId: 'k1' },
      { key: 'interview.riester', value: 'Ja', reportId: 'a1' },
      { key: 'interview.riester-betrag', value: asCents(210000), reportId: 'a1' },
    ])
  })

  it('takes over nothing of a kind the app holds once, when two reports of it arrive for the year', () => {
    const second: TaxOfficeReport = { ...lstb, id: 'l2', sender: 'Zweite AG' }
    expect(prefillPlan([lstb, second], 2025)).toEqual({
      values: [],
      notTakenOver: [
        { reportId: 'l1', reason: 'mehrere-meldungen' },
        { reportId: 'l2', reason: 'mehrere-meldungen' },
      ],
    })
  })

  it('shows a Basisrente report without taking it over: the interview asks for it only of the self-paying', () => {
    const basis: TaxOfficeReport = { ...base, id: 'b1', kind: 'basisrente', contribution: asCents(300000) }
    expect(prefillPlan([basis], 2025)).toEqual({ values: [], notTakenOver: [{ reportId: 'b1', reason: 'kein-zielfeld' }] })
  })

  it('ignores reports of another year and drops an amount the mask could not hold', () => {
    const otherYear: TaxOfficeReport = { ...lstb, id: 'l0', taxYear: 2024 }
    const broken: TaxOfficeReport = { ...lstb, amounts: { bruttoarbeitslohn: asCents(-500), lohnsteuer: asCents(1251), kirchensteuer: asCents(30000) } }
    expect(prefillPlan([otherYear], 2025).values).toEqual([])
    expect(prefillPlan([broken], 2025).values).toEqual([
      { key: 'lstb.lohnsteuer', value: asCents(1251), reportId: 'l1' },
      { key: 'lstb.kirchensteuer', value: asCents(30000), reportId: 'l1' },
    ])
    const pension: TaxOfficeReport = { ...base, id: 'r1', kind: 'rentenbezugsmitteilung', pensionKind: 'GesetzlicheRente', annualAmount: asCents(1680001), startYear: 2019 }
    expect(prefillPlan([pension], 2025).values).toContainEqual({
      key: 'rente.jahresbetrag', value: 1680000, reportedCent: 1680001, reportId: 'r1',
    })
  })

  it('retains the reported cents and prepares all whole-euro fields alongside their gates', () => {
    const reports: TaxOfficeReport[] = [
      { ...base, id: 'r', kind: 'rentenbezugsmitteilung', pensionKind: 'GesetzlicheRente', annualAmount: asCents(1823456), startYear: 2019 },
      { ...base, id: 'k', kind: 'kranken-pflegeversicherung', basicHealth: asCents(543218), care: asCents(110001) },
      { ...base, id: 'a', kind: 'altersvorsorgevertrag', contribution: asCents(17501) },
    ]
    const plan = prefillPlan(reports, 2025)
    expect(plan.notTakenOver).toEqual([])
    expect(plan.values.filter(v => typeof v.value === 'number')).toEqual([
      { key: 'rente.jahresbetrag', reportId: 'r', value: 1823400, reportedCent: 1823456 },
      { key: 'interview.kv-pv-betrag', reportId: 'k', value: 543300, reportedCent: 543218 },
      { key: 'interview.pv-betrag', reportId: 'k', value: 110100, reportedCent: 110001 },
      { key: 'interview.riester-betrag', reportId: 'a', value: 17600, reportedCent: 17501 },
    ])
    const confirmed = new Map(plan.values.map(v => [v.key, { value: v.value, confirmed: true }]))
    expect(reportDeviations(plan, confirmed)).toEqual([])
    confirmed.set('interview.riester-betrag', { value: asCents(17000), confirmed: true })
    expect(reportDeviations(plan, confirmed)).toEqual([
      { key: 'interview.riester-betrag', reportId: 'a', reported: 17501, entered: 17000 },
    ])
  })
})

describe('reportDeviations — the notice of the check before printout (ADR-0121 rule 14)', () => {
  const plan = prefillPlan([lstb], 2025)

  it('names a confirmed value that differs from the report, with both values', () => {
    const current = new Map([
      ['lstb.bruttoarbeitslohn', { value: asCents(4750000), confirmed: true }],
      ['lstb.lohnsteuer', { value: asCents(620000), confirmed: true }],
    ])
    expect(reportDeviations(plan, current)).toEqual([{ key: 'lstb.bruttoarbeitslohn', reported: asCents(4800000), entered: asCents(4750000), reportId: 'l1' }])
  })

  it('is silent on unconfirmed and empty fields: the comparison in the mask handles those', () => {
    const current = new Map([
      ['lstb.bruttoarbeitslohn', { value: asCents(4750000), confirmed: false }],
      ['lstb.lohnsteuer', { value: null, confirmed: true }],
    ])
    expect(reportDeviations(plan, current)).toEqual([])
  })
})

describe('expectedLetterOn — when the letter with the code should be there', () => {
  it('is fourteen days after the request', () => {
    expect(expectedLetterOn('2026-12-03')).toBe('2026-12-17')
    expect(expectedLetterOn('2026-12-24')).toBe('2027-01-07')
  })

  it('refuses a date it cannot read', () => {
    expect(() => expectedLetterOn('3.12.2026')).toThrow(RangeError)
  })
})

describe('prefillYears — which years are retrieved (ADR-0121 rules 8 and 9)', () => {
  it('every past year the app calculates, without the ones filed or done', () => {
    expect(prefillYears('2026-12-03', [])).toEqual([2025, 2024, 2023, 2022])
    expect(prefillYears('2026-12-03', [2023])).toEqual([2025, 2024, 2022])
  })

  it('the running year only once its reports can exist, from February of the next year', () => {
    expect(prefillYears('2027-01-31', [])).not.toContain(2026)
    expect(prefillYears('2027-02-01', [])).toContain(2026)
  })
})

describe('backgroundRetrievalDue — the weekly retrieval (ADR-0121 rule 8)', () => {
  const now = new Date('2027-03-10T08:00:00Z')

  it('is due a week after the last retrieval, and for an account never retrieved', () => {
    expect(backgroundRetrievalDue('2027-03-10', now, new Date('2027-03-03T08:00:00Z'))).toBe(true)
    expect(backgroundRetrievalDue('2027-03-10', now, new Date('2027-03-03T08:00:01Z'))).toBe(false)
    expect(backgroundRetrievalDue('2027-03-10', now, null)).toBe(true)
  })

  it('waits in January: the reports of the year just ended come from February', () => {
    expect(backgroundRetrievalDue('2027-01-31', new Date('2027-01-31T08:00:00Z'), null)).toBe(false)
    expect(backgroundRetrievalDue('2027-02-01', new Date('2027-02-01T08:00:00Z'), null)).toBe(true)
  })

  it('refuses a date it cannot read', () => {
    expect(() => backgroundRetrievalDue('10.03.2027', now, null)).toThrow(RangeError)
  })
})
