import { Inject, Injectable, Optional } from '@nestjs/common'
import { coupleAdvantageSeries, taxBalance, type CoupleAdvantageSeries, type CoupleComparison, type TaxBalance, type YearHistoryEntry } from '@steuereule/core'
import { OWL_EFFECT_REPOSITORY, type OwlEffectRepository } from '../owl-effect/owl-effect.repository.js'
import { HISTORY_REFERENCE_DATA, NO_HISTORY_REFERENCE_DATA, type HistoryReferenceData } from './history-reference-data.js'
import { pensionRoomYears, refundWaitTrends, statisticsYears, unusualYears, type PensionRoomUnavailable, type PensionRoomYear, type RefundWaitTrend, type StatisticsYear, type UnusualYear } from './trends/position-trends.js'
import { coldProgressionTrends, realFigures, taxRateTrends, type ColdProgressionTrend, type RealFigures, type TaxRateTrend } from './trends/tax-rate-trends.js'
import type { GatheredYear } from './year-history.service.js'

/** The insights across the years (ADR-0120): every one a pure function of the core over the facts the Verlauf gathered. */
export interface YearHistoryTrends {
  readonly taxRate: readonly TaxRateTrend[]
  /** Null while the price index is not wired or has no final year. */
  readonly real: RealFigures | null
  readonly coldProgression: readonly ColdProgressionTrend[]
  readonly couples: CoupleAdvantageSeries
  readonly refundWaits: readonly RefundWaitTrend[]
  readonly unusualPositions: readonly UnusualYear[]
  readonly statistics: readonly StatisticsYear[]
  readonly balance: TaxBalance
  readonly pensionRoom: readonly PensionRoomYear[]
  /** Years without a room: the partner's contributions are not known. */
  readonly pensionRoomUnavailable: readonly PensionRoomUnavailable[]
}

export interface TrendsContext {
  readonly years: readonly GatheredYear[]
  readonly entries: readonly YearHistoryEntry[]
  readonly couples: readonly CoupleComparison[]
}

/**
 * Builds the insights across the years. It reads two things the Verlauf does not already hold: the owl's recorded
 * effect and the reference tables; the rest is arithmetic over the gathered years, done by the core.
 */
@Injectable()
export class YearHistoryTrendsService {
  constructor(
    @Inject(OWL_EFFECT_REPOSITORY) private readonly owlEffects: OwlEffectRepository,
    @Optional() @Inject(HISTORY_REFERENCE_DATA) private readonly reference: HistoryReferenceData = NO_HISTORY_REFERENCE_DATA,
  ) {}

  async build(userId: string, context: TrendsContext): Promise<YearHistoryTrends> {
    const { years, entries, couples } = context
    const cpi = this.reference.consumerPriceIndex
    const pension = pensionRoomYears(years)
    const effects = await this.owlEffects.listForUser(userId)
    return {
      taxRate: taxRateTrends(years, entries),
      real: realFigures(entries, cpi),
      coldProgression: coldProgressionTrends(years, entries, cpi),
      couples: coupleAdvantageSeries(couples),
      refundWaits: refundWaitTrends(years, entries),
      unusualPositions: unusualYears(years, entries),
      statistics: statisticsYears(years, entries, this.reference.workExpenseAverages),
      balance: taxBalance(
        entries.map((e) => ({ year: e.year, incomeTax: e.steuerquote.incomeTax, refund: e.erstattung.amount })),
        effects.map((e) => ({ year: e.taxYear, fieldKey: e.fieldKey, effectFromEur: e.effectFromEur, effectToEur: e.effectToEur, day: e.confirmedOn })),
      ),
      pensionRoom: pension.rooms,
      pensionRoomUnavailable: pension.unavailable,
    }
  }
}
