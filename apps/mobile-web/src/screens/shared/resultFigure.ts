import type { TFunction } from 'i18next'
import { formatEuro, formatEuroRange } from '@steuereule/core'
import type { APP_NS } from '../../i18n/resources'

/** Which way an estimated result goes: exactly 0 €, a refund, a back payment, or a range from one to the other. */
export type ResultSide = 'even' | 'refund' | 'backPayment' | 'either'

export interface ResultFigure {
  readonly side: ResultSide
  /** The amount without its sign; the side says which way it goes. */
  readonly value: string
}

/**
 * An estimated result as the figure a hero shows, for the cockpit and the Strom summary alike: one amount for a
 * result without width, a range for one on one side of zero, and both sides by name for a range across zero
 * („100 € Nachzahlung bis 300 € Erstattung“), where a bare range would lose the sign of the lower bound.
 */
export function resultFigure(result: { readonly from: number; readonly to: number }, tr: TFunction<typeof APP_NS>): ResultFigure {
  const { from, to } = result
  if (from === to) return { side: from === 0 ? 'even' : from > 0 ? 'refund' : 'backPayment', value: formatEuro(Math.abs(from)) }
  if (from >= 0) return { side: 'refund', value: formatEuroRange(from, to) }
  if (to <= 0) return { side: 'backPayment', value: formatEuroRange(Math.abs(to), Math.abs(from)) }
  // Both bounds of a range in whole euros, rounded outward, like formatEuroRange.
  return { side: 'either', value: tr('cockpit.hero.ergebnisSpanne', { nachzahlung: formatEuro(Math.ceil(Math.abs(from))), erstattung: formatEuro(Math.ceil(to)) }) }
}
