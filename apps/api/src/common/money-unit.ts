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

// New routes use the canonical contract automatically. Only existing business masks still need the old in-process decimal representation.
const integerBusinessRoutes = new Set(['lohn', 'firmenwagen', 'bank', 'buch', 'buchungen', 'schnellerfassung', 'festschreibung', 'abschluss', 'anlagen', 'umsatzsteuer'])
export function usesIntegerMoney(path: readonly string[]): boolean {
  const route = path[0]
  if (route === 'selbststaendig') return integerBusinessRoutes.has(path[1] ?? '')
  return !!route
}
