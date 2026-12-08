import {
  exchangeRateEffect,
  extraThousand,
  marginalTaxShare,
  reductionWaterfall,
  savingPerHour,
  type AssessmentPositionValues,
  type CoupleComparison,
  type CrossBorderGroup,
  type ExchangeRateEffect,
  type ExtraThousand,
  type HistoryValue,
  type NetFigures,
  type ReductionInput,
  type ReductionWaterfall,
  type StepSource,
  type YearHistoryEntry,
} from '@steuereule/core'
import { churchTaxFactorOf } from '../church-tax.js'
import type { GatheredFiling, GatheredYear } from '../year-history.service.js'

/** „1.000 € mehr brutto“ (ADR-0126 §1): the extra gross the figure is for. */
export const EXTRA_GROSS_EUR = 1000

type Person = 'A' | 'B'

export interface PersonExtraThousand {
  readonly person: Person
  readonly result: ExtraThousand
}

export interface PersonExchangeRateEffect {
  readonly person: Person
  /** EUR per CHF this year and the year before. */
  readonly rate: number
  readonly previousRate: number
  readonly result: ExchangeRateEffect
}

export interface SavingPerHour {
  /** The active minutes the account measured for the year; 0 when none were. */
  readonly activeMinutes: number
  /** What the entered items saved (the waterfall's Werbungskosten above the lump sum, Vorsorge, agB, § 35a). */
  readonly savingEur: number
  /** Null below the minimum of measured time. */
  readonly perHourEur: number | null
}

/** The six analyses of one Bescheid year (ADR-0126); only a Bescheid year has them (§ 7). */
export interface YearAnalysis {
  readonly year: number
  readonly extraThousand: readonly PersonExtraThousand[]
  /** Null for two single returns or a Bescheid without taxable income and tax. */
  readonly waterfall: ReductionWaterfall | null
  readonly exchangeRate: readonly PersonExchangeRateEffect[]
  /** Null without a waterfall. */
  readonly perHour: SavingPerHour | null
}

/** What the Cockpit's estimate of a Bescheid year adds where the Bescheid has no line: today's declaration. */
export interface DeclaredExtras {
  readonly provisionEur: number | null
  readonly extraordinaryEur: number | null
  readonly childAllowance: { readonly allowanceEur: number; readonly childBenefitEur: number } | null
  readonly householdReductionEur: number | null
}

export interface AnalysisFacts {
  readonly years: readonly GatheredYear[]
  readonly entries: readonly YearHistoryEntry[]
  readonly couples: readonly CoupleComparison[]
  readonly crossBorder: CrossBorderGroup | null
  /** Active minutes per tax year. */
  readonly activeMinutes: ReadonlyMap<number, number>
  /** Today's declaration of a year, keyed by year; absent where the estimate had none. */
  readonly declared: ReadonlyMap<number, DeclaredExtras>
}

const exactValue = (v: HistoryValue): number | null => (v.tier === 'bescheid' ? v.value : null)

/** The person's social contributions as a share of the gross wage; null without both exactly. */
function socialShareOf(net: NetFigures | null): number | null {
  if (net === null) return null
  const gross = exactValue(net.brutto)
  const social = exactValue(net.sozialversicherung)
  return gross === null || social === null || gross <= 0 ? null : social / gross
}

/** In a single return the Bescheid's one column is person A's, whoever filed it. */
const columnOf = (filing: GatheredFiling, person: Person): Person => (filing.person === null ? person : 'A')

/** The persons a filing covers: both in a joint return, the filing person in a single one. */
const personsOf = (filing: GatheredFiling, g: GatheredYear): Person[] => (filing.person !== null ? [filing.person] : g.input.people.B === null ? ['A'] : ['A', 'B'])

function extraThousandOf(g: GatheredYear, entry: YearHistoryEntry): PersonExtraThousand[] {
  return g.filings.flatMap((filing) => {
    const assessed = filing.facts.assessment ?? {}
    const taxableIncome = assessed.zuVersteuerndesEinkommen
    if (taxableIncome === undefined) return []
    return personsOf(filing, g).flatMap((person) => {
      const socialShare = socialShareOf(entry.netto[person])
      if (socialShare === null) return []
      const result = extraThousand({
        year: g.year,
        filingType: filing.person === null ? g.input.filingType : 'einzel',
        taxableIncome,
        churchTaxFactor: churchTaxFactorOf(assessed),
        socialShare,
        extraEur: EXTRA_GROSS_EUR,
      })
      return result === null ? [] : [{ person, result }]
    })
  })
}

const fromBescheid = (amount: number | null, fallback: number | null): { amount: number; source: StepSource } | null =>
  amount !== null ? { amount, source: 'bescheid' } : fallback !== null ? { amount: fallback, source: 'erklaerung' } : null

const sumOf = (values: AssessmentPositionValues, ids: ReadonlyArray<keyof AssessmentPositionValues>): number | null => {
  const found = ids.map((id) => values[id]).filter((v): v is number => v !== undefined)
  return found.length === 0 ? null : found.reduce((s, v) => s + v, 0)
}

/** The waterfall of a year with one filing (ADR-0126 §2); null for two single returns. */
function waterfallOf(g: GatheredYear, entry: YearHistoryEntry, couples: readonly CoupleComparison[], declared: DeclaredExtras | undefined): ReductionWaterfall | null {
  if (g.filings.length !== 1) return null
  const filing = g.filings[0]!
  const assessed = filing.facts.assessment ?? {}
  const { zuVersteuerndesEinkommen: taxableIncome, festgesetzteSteuer: assessedTax } = assessed
  if (taxableIncome === undefined || assessedTax === undefined) return null
  let workExpensesSource: StepSource = 'bescheid'
  const workExpenses = personsOf(filing, g).flatMap((person) => {
    const figures = entry.werbungskosten[person]
    if (figures === null) return []
    const lumpSum = figures.pauschbetrag ?? 0
    const fromAssessment = assessed[`werbungskosten${columnOf(filing, person)}`]
    if (fromAssessment !== undefined) return [{ amount: fromAssessment, lumpSum }]
    const total = exactValue(figures.total) ?? (figures.total.tier === 'schaetzung' ? figures.total.range.from : null)
    if (total === null) return []
    workExpensesSource = 'erklaerung'
    return [{ amount: total, lumpSum }]
  })
  const couple = couples.find((c) => c.year === g.year)
  const input: ReductionInput = {
    year: g.year,
    filingType: filing.person === null ? g.input.filingType : 'einzel',
    taxableIncome,
    assessedTax,
    workExpenses,
    workExpensesSource,
    provision: fromBescheid(sumOf(assessed, ['vorsorgeaufwand', 'sonderausgaben']), declared?.provisionEur ?? null),
    extraordinary: fromBescheid(assessed.aussergewoehnlicheBelastungen ?? null, declared?.extraordinaryEur ?? null),
    childAllowance: declared?.childAllowance ?? null,
    splittingSaving: filing.person === null && g.input.filingType === 'zusammen' && couple?.status === 'gerechnet' ? couple.jointSaving : null,
    reduction35a: fromBescheid(assessed.steuerermaessigung35a ?? null, declared?.householdReductionEur ?? null),
  }
  return reductionWaterfall(input)
}

function exchangeRateOf(year: number, crossBorder: CrossBorderGroup | null, entry: YearHistoryEntry, extra: readonly PersonExtraThousand[]): PersonExchangeRateEffect[] {
  if (crossBorder === null) return []
  return crossBorder.years.flatMap((row) => {
    if (row.year !== year) return []
    const previous = crossBorder.years.find((p) => p.year === year - 1 && p.person === row.person)
    const marginal = extra.find((e) => e.person === row.person)
    const socialShare = socialShareOf(entry.netto[row.person])
    if (previous === undefined || marginal === undefined || socialShare === null) return []
    const result = exchangeRateEffect({
      grossChf: row.grossChf,
      // The Swiss contributions at the person's average rate: the Lohnausweis' lines are not split by employer.
      socialChf: row.grossChf * socialShare,
      rate: row.rate,
      previousRate: previous.rate,
      marginalTaxShare: marginalTaxShare(marginal.result),
    })
    return [{ person: row.person, rate: row.rate, previousRate: previous.rate, result }]
  })
}

/** A Bescheid year: every filing has its Bescheid's values (ADR-0126 §7, only these years show figures). */
const isAssessedYear = (g: GatheredYear): boolean => g.filings.length > 0 && g.filings.every((f) => f.facts.assessment !== null)

/** The six analyses for every Bescheid year, oldest first (ADR-0126). */
export function yearAnalyses(facts: AnalysisFacts): YearAnalysis[] {
  const byYear = new Map(facts.entries.map((e) => [e.year, e]))
  return facts.years
    .filter(isAssessedYear)
    .sort((a, b) => a.year - b.year)
    .flatMap((g) => {
      const entry = byYear.get(g.year)
      if (entry === undefined) return []
      const extra = extraThousandOf(g, entry)
      const waterfall = waterfallOf(g, entry, facts.couples, facts.declared.get(g.year))
      const minutes = facts.activeMinutes.get(g.year) ?? 0
      return [
        {
          year: g.year,
          extraThousand: extra,
          waterfall,
          exchangeRate: exchangeRateOf(g.year, facts.crossBorder, entry, extra),
          perHour: waterfall === null ? null : { activeMinutes: minutes, savingEur: waterfall.enteredSavingEur, perHourEur: savingPerHour(waterfall.enteredSavingEur, minutes) },
        },
      ]
    })
}

/** The Bescheid years the analyses need today's declaration for: one filing each. */
export function yearsNeedingDeclaration(years: readonly GatheredYear[]): Array<{ year: number; dataUserId: string }> {
  return years.filter((g) => isAssessedYear(g) && g.filings.length === 1).map((g) => {
    const filing = g.filings[0]!
    const person = filing.person === 'B' ? g.persons.B : g.persons.A
    return { year: g.year, dataUserId: (person ?? g.persons.A).dataUserId }
  })
}
