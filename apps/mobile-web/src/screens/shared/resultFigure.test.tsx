// The figure of an estimated result, as the cockpit's hero and the Strom summary both show it.
import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import { formatEuro, formatEuroRange } from '@steuereule/core'
import type { APP_NS } from '../../i18n/resources'
import { resultFigure } from './resultFigure'

/** Echoes the key and its options, so a test reads which sentence was chosen with which values. */
const tr = ((key: string, options?: Record<string, unknown>) =>
  options === undefined ? key : `${key} ${JSON.stringify(options)}`) as unknown as TFunction<typeof APP_NS>

describe('resultFigure', () => {
  it('shows a result without width as one amount, on the side it lies', () => {
    expect(resultFigure({ from: 500, to: 500 }, tr)).toEqual({ side: 'refund', value: formatEuro(500) })
    expect(resultFigure({ from: -250, to: -250 }, tr)).toEqual({ side: 'backPayment', value: formatEuro(250) })
  })

  it('calls exactly 0 € neither a refund nor a back payment', () => {
    expect(resultFigure({ from: 0, to: 0 }, tr)).toEqual({ side: 'even', value: formatEuro(0) })
  })

  it('shows a range on one side of zero as a range of amounts, smaller first', () => {
    expect(resultFigure({ from: 400, to: 500 }, tr)).toEqual({ side: 'refund', value: formatEuroRange(400, 500) })
    expect(resultFigure({ from: -500, to: -400 }, tr)).toEqual({ side: 'backPayment', value: formatEuroRange(400, 500) })
    expect(resultFigure({ from: 0, to: 120 }, tr)).toEqual({ side: 'refund', value: formatEuroRange(0, 120) })
    expect(resultFigure({ from: -120, to: 0 }, tr)).toEqual({ side: 'backPayment', value: formatEuroRange(0, 120) })
  })

  it('names both sides of a range across zero, in whole euros rounded outward', () => {
    expect(resultFigure({ from: -100, to: 300 }, tr)).toEqual({
      side: 'either',
      value: `cockpit.hero.ergebnisSpanne ${JSON.stringify({ nachzahlung: formatEuro(100), erstattung: formatEuro(300) })}`,
    })
    expect(resultFigure({ from: -150.4, to: 300.2 }, tr).value).toBe(
      `cockpit.hero.ergebnisSpanne ${JSON.stringify({ nachzahlung: formatEuro(151), erstattung: formatEuro(301) })}`,
    )
  })
})
