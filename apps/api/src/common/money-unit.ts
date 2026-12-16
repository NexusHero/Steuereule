import type { MoneyUnit } from '@steuereule/core'

/** OpenAPI keeps the installed v1 schema. This extension describes the negotiated minor-v1 representation. */
export function moneyUnit(unit: MoneyUnit | 'context' | 'field' | 'percent' | 'minor' | 'byKey' | 'catalog' | 'companions' | 'display' | 'centMap' | 'payrollMap' | 'euroOrText') {
  return { 'x-money-unit': unit }
}

/** The schema inside validation is an integer. Installed clients see the v1 projection. */
export function moneyCount(unit: MoneyUnit) {
  return { ...moneyUnit(unit), type: 'integer' as const }
}

/** The installed v1 contract exposes this field as text. Strip this metadata on publication. */
export function moneyTextCount(unit: MoneyUnit) {
  return { ...moneyCount(unit), 'x-money-legacy-text': true }
}

// Route groups already validated and returned in minor units.
const integerModels: Readonly<Record<string, readonly string[]>> = {
  Lstb: ['lstb', 'lstb-zeilen', 'lstb-kirchensteuer', 'lstb-zuschuesse'],
  ChSalaryCertificate: ['ch-lohnausweis'],
  Commute: ['arbeitsweg'],
  PrepaymentNotice: ['vorauszahlungen'],
  Child: ['kinder'],
  Pension: ['rente'],
  Capital: ['kapital'],
  RentalProperty: ['vermietung'],
  Marking: ['bestaetigung'],
  WageTaxAllowance: ['lohnsteuer-freibetrag'],
  TaxOfficeReport: ['belegabruf'],
  Deadlines: ['fristen'],
  OwlCards: ['eulen-karten'],
  Receipt: ['parse', 'inhaber'],
  AdvisorChatMessage: ['advisor'],
  InterviewAnswer: ['interview'],
  Assessment: ['bescheid'],
  FilingTypeComparison: ['veranlagungsartenvergleich'],
  Cockpit: ['cockpit'],
  YearPreview: ['vorschau'],
  TaxEstimate: ['steuerschaetzung'],
  TaxClassComparison: ['steuerklassenvergleich'],
}
const integerRoutes = new Set(Object.values(integerModels).flat())
export const usesIntegerMoney = (path: readonly string[]) => integerRoutes.has(path[0] ?? '') || integerRoutes.has(path.join('/'))
