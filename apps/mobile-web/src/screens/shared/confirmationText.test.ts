import { expect, it } from 'vitest'
import { createAppI18n } from '../../i18n/app-i18n'
import { fieldLabelText, instanceText, valueText } from './confirmationText'

const tr = createAppI18n('de').t

it('does not drop the person or expose an internal key when confirming incomplete proposals', () => {
  expect(fieldLabelText(tr, { screen: 'interview', field: 'unknown-field' })).toBe('Weitere Angabe')
  expect(fieldLabelText(tr, { screen: 'lstb', field: 'unknown-field' })).toBe('Weitere Angabe')
  expect(instanceText(tr, { screen: 'kind', instance: 'k', instanceLabel: '  ' })).toBe('Kind (ohne Namen)')
  expect(instanceText(tr, { screen: 'vermietung', instance: 'a', instanceLabel: null })).toBe('Mietobjekt (ohne Adresse)')
  expect(instanceText(tr, { screen: 'rente', instance: 'r', instanceLabel: ' Zusatzrente ' })).toBe('Zusatzrente')
  expect(valueText(tr, { screen: 'buchung', field: 'draft' }, '{')).toBe('Buchungsentwurf nicht lesbar')
})
it('keeps ambiguous values visible without changing the amount, weekday or choice', () => {
  expect(valueText(tr, { screen: 'commute', field: 'workdays' }, '1,9')).toMatch(/, 9$/)
  expect(valueText(tr, { screen: 'commute', field: 'claimHomeOffice' }, '?')).toBe('?')
  expect(valueText(tr, { screen: 'kind', field: 'geburtsdatum' }, 'offen')).toBe('offen')
  expect(valueText(tr, { screen: 'lstb', field: 'lohnsteuer' }, '124.02')).toContain('124,02')
  expect(valueText(tr, { screen: 'lstb', field: 'lohnsteuer' }, '124')).not.toContain('124,00')
})
