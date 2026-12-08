import { Inject, Injectable } from '@nestjs/common'
import type { AdvisorHistoryAnalysisReading, CoupleAdvantageSeries } from '@steuereule/core'
import type { HistoryAnalysisReader } from '../advisor/history-analysis.port.js'
import type { RealFigures } from './trends/tax-rate-trends.js'
import type { YearAnalysis } from './trends/year-analysis-trends.js'
import { YearHistoryService, type YearHistory } from './year-history.service.js'

type ReadingYear = AdvisorHistoryAnalysisReading['years'][number]

function realNetOf(year: number, history: YearHistory, real: RealFigures | null): ReadingYear['realNet'] {
  const entry = history.years.find((e) => e.year === year)
  const value = real?.years.find((r) => r.year === year)?.netto ?? null
  const nominal = entry?.netto.beide.netto
  if (value === null || value.tier !== 'bescheid' || nominal === undefined || nominal.tier !== 'bescheid') return null
  return { nominalEur: nominal.value, realEur: value.value, referenceYear: value.referenceYear }
}

function splittingOf(year: number, couples: CoupleAdvantageSeries): ReadingYear['splitting'] {
  const point = couples.points.find((p) => p.year === year)
  if (point === undefined) return null
  return point.advantage.kind === 'exact' ? { better: point.better, advantageEur: point.advantage.value } : { better: point.better, fromEur: point.advantage.range.from, toEur: point.advantage.range.to }
}

/** The owl's reading of one Bescheid year: the trends' figures, renamed to the euro keys the owl's answer is checked against. */
export function readingYearOf(a: YearAnalysis, history: YearHistory): ReadingYear {
  return {
    year: a.year,
    extraThousand: a.extraThousand.map(({ person, result }) => ({ person, ...result })),
    reductions: a.waterfall === null ? null : { withoutReductionsEur: a.waterfall.withoutReductionsEur, assessedTaxEur: a.waterfall.assessedTaxEur, steps: a.waterfall.steps.map((s) => ({ ...s })) },
    reductionsMissing: a.waterfallMissing,
    realNet: realNetOf(a.year, history, history.trends.real),
    exchangeRate: a.exchangeRate.map(({ person, rate, previousRate, result }) => ({ person, rate, previousRate, ...result })),
    splitting: splittingOf(a.year, history.trends.couples),
    perHour: a.perHour === null ? null : { ...a.perHour },
  }
}

/** Builds the Verlauf once and hands its analyses on (ADR-0126 §8): the same figures the Verlauf shows. */
@Injectable()
export class YearHistoryAnalysisReader implements HistoryAnalysisReader {
  constructor(@Inject(YearHistoryService) private readonly history: YearHistoryService) {}

  async read(userId: string): Promise<AdvisorHistoryAnalysisReading> {
    const history = await this.history.get(userId)
    return { years: history.trends.analysis.map((a) => readingYearOf(a, history)) }
  }
}
