import { describe, expect, it } from 'vitest'
import { fieldUnit } from './money'
import { minorAmount, majorText, exactCentsFromText, exactRappenFromText, centsFromEuro } from '../common/cents'

describe('tax money', () => {
  it('distinguishes exact external amounts from deliberate calculation rounding', () => {
    expect(exactCentsFromText('10.01')).toBe(1001)
    expect(exactRappenFromText('10.01')).toBe(1001)
    expect(() => exactCentsFromText('1.005')).toThrow()
    expect(() => exactRappenFromText('1.005')).toThrow()
    expect(centsFromEuro(1.005)).toBe(101)
  })

  it.each([
    ['0', 0], ['-0.01', -1], ['0.1', 10], ['1.00', 100], ['12345.67', 1234567], ['90071992547409.91', Number.MAX_SAFE_INTEGER],
  ] as const)('converts %s without multiplying a float', (input, expected) => {
    expect(minorAmount(input)).toBe(expected)
    expect(minorAmount(majorText(expected))).toBe(expected)
  })

  it('refuses ambiguous, unsafe or sub-cent values', () => {
    for (const value of ['1e2', '1.234', '1,45', ' 12', '', '90071992547409.92', NaN, Infinity, 1.005]) expect(() => minorAmount(value)).toThrow()
    for (const value of [0.01, Infinity, -Number.MAX_SAFE_INTEGER - 1]) expect(() => majorText(value)).toThrow()
    expect(majorText(-1)).toBe('-0.01')
    expect(majorText(12000)).toBe('120')
  })

  it('identifies CHF by the underlying mask, including fields without a currency suffix', () => {
    expect(fieldUnit('chLohnausweis', 'bruttolohn-total')).toBe('rappen')
    expect(fieldUnit('chLohnausweis', 'krankenkasseChf')).toBe('rappen')
    expect(fieldUnit('chLohnausweis', 'wechselkurs')).toBeUndefined()
    expect(fieldUnit('chLohnausweis', 'nbuvArbeitgeberProzent')).toBeUndefined()
    expect(fieldUnit('interview', 'spenden-betrag')).toBe('cent')
    expect(fieldUnit('interview', 'weg')).toBeUndefined()
    expect(fieldUnit('interview', 'tage')).toBeUndefined()
    expect(fieldUnit('interview', 'ch-nichtrueckkehrtage')).toBeUndefined()
    expect(fieldUnit('vermietung', 'baujahr')).toBeUndefined()
    expect(fieldUnit('vermietung', 'depreciationStatement')).toBe('cent')
    expect(fieldUnit('kind', 'swissFamilyAllowanceEur')).toBe('cent')
    expect(fieldUnit('lstb', 'lohnsteuer')).toBe('cent')
    expect(fieldUnit('assessment', 'erstattung')).toBe('cent')
    expect(fieldUnit('assessment', 'assessmentDate')).toBeUndefined()
    expect(fieldUnit('unbekannt', 'amountEur')).toBeUndefined()
  })
})
