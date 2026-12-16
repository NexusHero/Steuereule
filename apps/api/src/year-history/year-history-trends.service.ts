import { centsFromEuro } from '@steuereule/core'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { coupleAdvantageSeries, taxBalance, type CoupleAdvantageSeries, type CoupleComparison, type CrossBorderGroup, type TaxBalance, type YearHistoryEntry } from '@steuereule/core'
import { ACTIVE_TIME_REPOSITORY, type ActiveTimeRepository } from '../active-time/active-time.repository.js'
import { OWL_EFFECT_REPOSITORY, type OwlEffectRepository } from '../owl-effect/owl-effect.repository.js'
import { TaxEstimateService } from '../tax-estimate/tax-estimate.service.js'
import { HISTORY_REFERENCE_DATA, NO_HISTORY_REFERENCE_DATA, type HistoryReferenceData } from './history-reference-data.js'
import { pensionRoomYears, refundWaitTrends, statisticsYears, unusualYears, type PensionRoomUnavailable, type PensionRoomYear, type RefundWaitTrend, type StatisticsYear, type UnusualYear } from './trends/position-trends.js'
import { coldProgressionTrends, realFigures, taxRateTrends, type ColdProgressionTrend, type RealFigures, type TaxRateTrend } from './trends/tax-rate-trends.js'
import { yearAnalyses, yearsNeedingDeclaration, type DeclaredExtras, type YearAnalysis } from './trends/year-analysis-trends.js'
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
  /** The six analyses of every Bescheid year (ADR-0126). */
  readonly analysis: readonly YearAnalysis[]
}

export interface TrendsContext {
  readonly years: readonly GatheredYear[]
  readonly entries: readonly YearHistoryEntry[]
  readonly couples: readonly CoupleComparison[]
  /** The Swiss wages of the years, for the exchange-rate effect; null without any. */
  readonly crossBorder?: CrossBorderGroup | null
}

/**
 * Builds the insights across the years. It reads two things the Verlauf does not already hold: the owl's recorded
 * effect and the reference tables; the rest is arithmetic over the gathered years, done by the core.
 */
@Injectable()
export class YearHistoryTrendsService {
  constructor(
    @Inject(OWL_EFFECT_REPOSITORY) private readonly owlEffects: OwlEffectRepository,
    @Inject(ACTIVE_TIME_REPOSITORY) private readonly activeTime: ActiveTimeRepository,
    @Inject(TaxEstimateService) private readonly estimates: TaxEstimateService,
    @Optional() @Inject(HISTORY_REFERENCE_DATA) private readonly reference: HistoryReferenceData = NO_HISTORY_REFERENCE_DATA,
  ) {}

  async build(userId: string, context: TrendsContext): Promise<YearHistoryTrends> {
    const { years, entries, couples } = context
    const cpi = this.reference.consumerPriceIndex
    const pension = pensionRoomYears(years)
    const [effects, activeYears, declared] = await Promise.all([
      this.owlEffects.listForUser(userId),
      this.activeTime.listForUser(userId),
      this.declaredExtras(years),
    ])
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
        effects.map((e) => ({ year: e.taxYear, fieldKey: e.fieldKey, effectFromCent: e.effectFromCent, effectToCent: e.effectToCent, day: e.confirmedOn })),
      ),
      pensionRoom: pension.rooms,
      pensionRoomUnavailable: pension.unavailable,
      analysis: yearAnalyses({
        years,
        entries,
        couples,
        crossBorder: context.crossBorder ?? null,
        consumerPriceIndex: cpi,
        activeMinutes: new Map(activeYears.map((a) => [a.year, a.minutes])),
        declared,
      }),
    }
  }

  /**
   * What today's declaration of a Bescheid year adds where the Bescheid has no line (Kinderfreibetrag, and the
   * Vorsorge, agB and § 35a a Bescheid entered by hand may lack): the Cockpit's estimate, read once per year
   * that needs it (see yearsNeedingDeclaration).
   */
  private async declaredExtras(years: readonly GatheredYear[]): Promise<Map<number, DeclaredExtras>> {
    const out = new Map<number, DeclaredExtras>()
    await Promise.all(
      yearsNeedingDeclaration(years).map(async ({ year, dataUserId }) => {
        try {
          const state = await this.estimates.getState(dataUserId, year)
          if (state.kind !== 'spanne') return
          const breakdown = state.breakdown
          const child = breakdown?.childAllowance
          out.set(year, {
            // The lower end of the range: the step claims no more than the estimate is sure of.
            provisionEur: centsFromEuro(state.provision.from),
            specialExpensesEur: centsFromEuro(state.specialExpenses),
            extraordinaryEur: breakdown?.extraordinaryBurdenEur === undefined ? null : centsFromEuro(breakdown.extraordinaryBurdenEur),
            childAllowance: child?.used === true ? { allowanceEur: centsFromEuro(child.allowanceEur), childBenefitEur: centsFromEuro(child.childBenefitEur) } : null,
            householdReductionEur: breakdown?.householdReductionEur === undefined ? null : centsFromEuro(breakdown.householdReductionEur),
          })
        } catch {
          // A year without a tariff has no estimate; its waterfall takes what the Bescheid has.
        }
      }),
    )
    return out
  }
}
