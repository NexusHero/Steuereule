import { describe, expect, it } from 'vitest'
import type { Answers } from './answers'
import { filingObligation } from './filing-obligation'
import { wageTaxAllowance } from './wage-tax-allowance'

// H5 (UX review 2026-11): the deadline banner may only alarm when the return is mandatory
// (Pflichtveranlagung, § 46 EStG / § 149 AO). A voluntary return (Antragsveranlagung) has four years.

const employee: Answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }

describe('filingObligation', () => {
  it('is unklar before any answer — nothing alarming without facts', () => {
    expect(filingObligation({})).toBe('unklar')
  })

  it('is freiwillig for a plain single employee', () => {
    expect(filingObligation(employee)).toBe('freiwillig')
    expect(
      filingObligation({
        ...employee,
        einkuenfte: 'Nein',
        lohnersatz: 'Nein',
        nebenjob: 'Minijob',
        abfindung: 'Nein',
        'vorauszahlungen-gate': 'Nein',
      }),
    ).toBe('freiwillig')
  })

  it.each<[string, Answers]>([
    ['job Selbstständig', { job: 'Selbstständig' }],
    ['job Beides', { job: 'Beides' }],
    ['Grenzgänger Schweiz', { ausland: 'Ja, in die Schweiz' }],
    ['other foreign country', { ausland: 'In ein anderes Land' }],
    ['Lohnersatz', { lohnersatz: 'Ja' }],
    ['second employer (Steuerklasse VI)', { nebenjob: 'Nebenjob' }],
    ['Abfindung', { abfindung: 'Ja' }],
    ['prepayments set', { 'vorauszahlungen-gate': 'Ja' }],
  ])('is pflicht with %s', (_label, extra) => {
    expect(filingObligation({ ...employee, ...extra })).toBe('pflicht')
  })

  it.each<[string, Answers]>([
    ['Rente', { job: 'Rente' }],
    ['Verheiratet', { familienstand: 'Verheiratet' }],
    ['Kapitalerträge', { einkuenfte: 'Kapitalerträge' }],
    ['Vermietung', { einkuenfte: 'Vermietung' }],
    ['both other incomes', { einkuenfte: 'Beides' }],
  ])('is unklar with %s', (_label, extra) => {
    expect(filingObligation({ ...employee, ...extra })).toBe('unklar')
  })

  it('a mandatory reason wins over an unclear one', () => {
    expect(filingObligation({ ...employee, familienstand: 'Verheiratet', ausland: 'Ja, in die Schweiz' })).toBe('pflicht')
    expect(filingObligation({ job: 'Rente', 'vorauszahlungen-gate': 'Ja' })).toBe('pflicht')
  })

  // § 46 Abs. 2 Nr. 4 EStG (#650): a Freibetrag of § 39a Abs. 1 Satz 1 Nr. 1 to 3, 5 or 6 with an
  // Arbeitslohn above the threshold makes the return mandatory; the core computes which it is.
  describe('with a wage tax allowance (Freibetrag nach § 39a EStG)', () => {
    const commuter = wageTaxAllowance({
      year: 2026,
      persons: [{ workExpensesEur: 8000 }],
      specialExpensesEur: 0,
      extraordinaryBurdens: null,
      rentalObjects: [],
      householdServicesReductionEur: 0,
      childrenWithoutChildBenefit: 0,
      applicationDate: '2026-01-10',
      wageEur: 45000,
      basis: 'vorjahr',
    })
    if (commuter.kind !== 'allowance') throw new Error('expected an allowance')

    it('is pflicht for a plain employee who has one for Werbungskosten', () => {
      expect(filingObligation(employee, { wageTaxAllowance: commuter })).toBe('pflicht')
    })

    it('stays freiwillig when the allowance does not oblige (only the Behinderten-Pauschbetrag, or a wage below the threshold)', () => {
      expect(filingObligation(employee, { wageTaxAllowance: { ...commuter, mandatoryFiling: 'nein' } })).toBe('freiwillig')
    })

    it('is unklar when the wage is not known yet', () => {
      expect(filingObligation(employee, { wageTaxAllowance: { ...commuter, mandatoryFiling: 'unklar' } })).toBe('unklar')
    })

    it('is pflicht even before any answer — the allowance alone decides it', () => {
      expect(filingObligation({}, { wageTaxAllowance: commuter })).toBe('pflicht')
    })

    it('without an allowance nothing changes', () => {
      expect(filingObligation(employee, {})).toBe('freiwillig')
      expect(filingObligation(employee, { wageTaxAllowance: null })).toBe('freiwillig')
    })
  })
})
