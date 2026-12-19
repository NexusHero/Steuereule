import { asCents, exactCentsFromText, type MarkedValue } from '@steuereule/core'
import { InvalidInputError } from './domain-error.js'

/** Text can still come from a form or an existing draft. A tagged input already holds the count. */
export function fieldCents(value: NonNullable<MarkedValue>) {
  return typeof value === 'number' ? asCents(value) : exactCentsFromText(value)
}

export function fieldText(value: MarkedValue) {
  if (typeof value === 'number') throw new InvalidInputError('FIELD_VALUE_INVALID', 'Dieses Feld erwartet Text.')
  return value
}

/**
 * How the confirmation path reads and writes one screen's fields (ADR-0066). Each feature module
 * provides the access for its own screen from its repository port; the confirmation module composes them.
 */
export interface ScreenAccess {
  readonly fields: readonly string[]
  readonly withInstance: boolean
  draftRestriction?(userId: string, taxYear: number): Promise<string | null>
  read(userId: string, taxYear: number, instance: string | null): Promise<Readonly<Record<string, MarkedValue>> | null>
  write(userId: string, taxYear: number, instance: string | null, field: string, value: MarkedValue): Promise<boolean>
}
