import type { MoneyUnit } from '@steuereule/core'

/** OpenAPI keeps the installed v1 schema. This extension describes the negotiated minor-v1 representation. */
export function moneyUnit(unit: MoneyUnit | 'context' | 'field' | 'percent' | 'minor' | 'byKey' | 'catalog' | 'companions' | 'display' | 'centMap' | 'payrollMap' | 'euroOrText') {
  return { 'x-money-unit': unit }
}

/** The schema inside validation is an integer. Installed clients see the v1 projection. */
export function moneyCount(unit: MoneyUnit) {
  return { ...moneyUnit(unit), type: 'integer' as const }
}

// A route moves only with its request DTOs, repository, readback and derived lines.
const integerRoutes = new Set(['lstb', 'lstb-zeilen', 'lstb-kirchensteuer', 'lstb-zuschuesse', 'ch-lohnausweis', 'arbeitsweg', 'vorauszahlungen'])
export const usesIntegerMoney = (route: string | undefined) => integerRoutes.has(route ?? '')
