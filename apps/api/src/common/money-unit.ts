import type { MoneyUnit } from '@steuereule/core'

/** OpenAPI keeps the installed v1 schema. This extension describes the negotiated minor-v1 representation. */
export function moneyUnit(unit: MoneyUnit | 'context' | 'field' | 'percent') {
  return { 'x-money-unit': unit }
}
