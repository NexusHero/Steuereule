import {
  AHV_IV_EMPLOYEE_RATE,
  CONTRIBUTION_PARAMETERS,
  annexNGreMinor,
  asCents, centsFromEuro, rappenFromChf, type Cents,
  exchangeRateEffect,
  extraThousand,
  getTaxYearParameters,
  isSupportedIncomeTaxYear,
  marginalSocial,
  provisionFromWageTaxCertificate,
  provisionOnExtraGross,
  realValue,
  reductionWaterfall,
  savingPerHour,
  tariffExplainsAssessedTax,
  type ConsumerPriceIndex,
  type CoupleComparison,
  type CrossBorderGroup,
  type ExchangeRateEffect,
  type ExtraThousand,
  type HistoryValue,
  type MarginalSocial,
  type NetFigures,
  type PersonProvision,
  type ProvisionGrowth,
  type ReductionInput,
  type ReductionWaterfall,
  type StepSource,
  type YearHistoryEntry,
} from '@steuereule/core'
import { allowanceOpen, exchangeRateFromRecord, nGreRappenFromRecord } from '../../ch-salary-certificate/salary-certificate-data.js'
import { churchTaxFactorOf } from '../church-tax.js'
import type { GatheredFiling, GatheredPerson, GatheredYear } from '../year-history.service.js'

/** „1.000 € mehr brutto“ (ADR-0126 §1): the extra gross the figure is for. */
export const EXTRA_GROSS_CENTS = centsFromEuro(1000)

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

/** A net wage of the year beside itself in the prices of `referenceYear` (ADR-0126 §3). */
export interface PersonRealNet {
  readonly person: Person | 'beide'
  readonly nominalEur: number
  readonly realEur: number
  readonly referenceYear: number
}

export interface SavingPerHour {
  /** The active minutes the account measured for the year; 0 when none were. */
  readonly activeMinutes: number
  /** What the entered items saved (the waterfall's Werbungskosten above the lump sum, other Sonderausgaben, agB, § 35a). */
  readonly savingEur: number
  /** Null below the minimum of measured time. */
  readonly perHourEur: number | null
}

/** The six analyses of one Bescheid year (ADR-0126); only a Bescheid year has them (§ 7). */
export interface YearAnalysis {
  readonly year: number
  /** The household's and each person's net wage, nominal and real; empty without the price index or an exact net. */
  readonly realNet: readonly PersonRealNet[]
  readonly extraThousand: readonly PersonExtraThousand[]
  readonly waterfall: ReductionWaterfall | null
  /** Why there is no waterfall; null when there is one. */
  readonly waterfallMissing: WaterfallMissing | null
  readonly exchangeRate: readonly PersonExchangeRateEffect[]
  /** Null without a waterfall. */
  readonly perHour: SavingPerHour | null
}

/**
 * `zweiErklaerungen`: two single returns have no joint waterfall. `ohneWerte`: the Bescheid has no taxable income
 * or tax, or the year has no tariff. `tarifWeichtAb`: the tariff does not give the assessed tax (§ 32b, § 32d,
 * § 34 …), so the steps would not add up to what really happened.
 */
export type WaterfallMissing = 'zweiErklaerungen' | 'ohneWerte' | 'tarifWeichtAb'

/** What the Cockpit's estimate of a Bescheid year adds where the Bescheid has no line: today's declaration. */
export interface DeclaredExtras {
  readonly provisionEur: number | null
  readonly specialExpensesEur: number | null
  readonly extraordinaryEur: number | null
  readonly childAllowance: { readonly allowanceEur: number; readonly childBenefitEur: number } | null
  readonly householdReductionEur: number | null
}

export interface AnalysisFacts {
  readonly years: readonly GatheredYear[]
  readonly entries: readonly YearHistoryEntry[]
  readonly couples: readonly CoupleComparison[]
  readonly crossBorder: CrossBorderGroup | null
  /** The price index the real figures are worked out with; null while none is wired. */
  readonly consumerPriceIndex: ConsumerPriceIndex | null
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

const hasContributionParameters = (year: number): year is keyof typeof CONTRIBUTION_PARAMETERS => year in CONTRIBUTION_PARAMETERS

/**
 * The contributions on the extra gross of a person (ADR-0126 §2): with the Swiss ALV ceiling for a Swiss wage of
 * the year, with the German ceilings where the year has them on record, else at the average rate. Null without
 * an exact gross wage and contributions.
 */
function socialOnExtraOf(year: number, person: Person, net: NetFigures | null, crossBorder: CrossBorderGroup | null): MarginalSocial | null {
  const averageShare = socialShareOf(net)
  const grossEur = net === null ? null : exactValue(net.brutto)
  if (averageShare === null || grossEur === null) return null
  const swissRow = crossBorder?.years.find((row) => row.year === year && row.person === person)
  const swissParameters = swissRow === undefined ? null : getTaxYearParameters(year).swissSocialSecurity
  const german = hasContributionParameters(year) ? CONTRIBUTION_PARAMETERS[year] : null
  return marginalSocial({
    extraEur: EXTRA_GROSS_CENTS,
    grossEur,
    averageShare,
    swiss: swissRow === undefined || swissParameters === null ? null : { grossChf: swissRow.grossChf, alvMaxWageChf: rappenFromChf(swissParameters.alvMaxWageChf), alvEmployeeRate: swissParameters.alvEmployeeRate },
    german: german === null ? null : { healthCeiling: centsFromEuro(german.healthCeiling), pensionCeiling: centsFromEuro(german.pensionCeiling), pensionAndUnemploymentShare: (german.pensionRate + german.unemploymentRate) / 2 },
  })
}

/**
 * The provision lines of the person's wage statements of the year: the German certificate's (Zeilen 22–27), the
 * basic pension lines of a Swiss Lohnausweis, or both added up. Null without a statement or while a German line
 * the deduction needs is not recorded.
 */
function provisionLinesOf(person: GatheredPerson | null): PersonProvision<Cents> | null {
  if (person === null) return null
  const german = person.lstb === null ? null : provisionFromWageTaxCertificate(person.lstb)
  if (german !== null && german.kind === 'unknown') return null
  const rate = exchangeRateFromRecord(person.ch)
  const assessed = person.ch === null || allowanceOpen(person.ch.nGre) || rate === null ? null : annexNGreMinor(nGreRappenFromRecord(person.ch, rate)).assessed
  const germanLines = german?.provision ?? null
  if (assessed === null) return germanLines
  return {
    pensionOwnEur: asCents((germanLines?.pensionOwnEur ?? 0) + assessed.pensionEmployeeEur),
    pensionEmployerEur: asCents((germanLines?.pensionEmployerEur ?? 0) + assessed.pensionEmployerEur),
    healthBasicEur: germanLines?.healthBasicEur ?? asCents(0),
    healthWithSickPayEur: germanLines?.healthWithSickPayEur ?? asCents(0),
    careEur: germanLines?.careEur ?? asCents(0),
    employerSubsidyEur: germanLines?.employerSubsidyEur ?? asCents(0),
    ...(germanLines?.employerCareSubsidyEur === undefined ? {} : { employerCareSubsidyEur: germanLines.employerCareSubsidyEur }),
    otherEur: asCents((germanLines?.otherEur ?? 0) + assessed.otherProvisionEur),
    reducedOtherCap: germanLines?.reducedOtherCap ?? false,
  }
}

/**
 * What the contributions on the extra gross add to the deduction for provision (ADR-0126 §2), from the lines of
 * everyone in the filing. Null while the person's own lines are not on record.
 */
function provisionDeductionOf(g: GatheredYear, people: readonly Person[], person: Person, growth: ProvisionGrowth): number | null {
  if (!isSupportedIncomeTaxYear(g.year)) return null
  const known = people.flatMap((p) => {
    const lines = provisionLinesOf(g.persons[p])
    return lines === null ? [] : [{ person: p, lines }]
  })
  const index = known.findIndex((k) => k.person === person)
  if (index < 0) return null
  return provisionOnExtraGross({ year: g.year, extraEur: EXTRA_GROSS_CENTS, persons: known.map((k) => k.lines), index, growth })
}

/** How the person's provision lines grow with the wage: a Swiss wage by AHV and IV, a German one inside the year's ceilings. */
function provisionGrowthOf(year: number, person: Person, grossEur: number, crossBorder: CrossBorderGroup | null): ProvisionGrowth {
  if (crossBorder?.years.some((row) => row.year === year && row.person === person)) return { kind: 'swiss', pensionRate: AHV_IV_EMPLOYEE_RATE }
  const german = hasContributionParameters(year) ? CONTRIBUTION_PARAMETERS[year] : null
  return { kind: 'german', grossEur, ceilings: german === null ? null : { healthCeiling: centsFromEuro(german.healthCeiling), pensionCeiling: centsFromEuro(german.pensionCeiling) } }
}

/** In a single return the Bescheid's one column is person A's, whoever filed it. */
const columnOf = (filing: GatheredFiling, person: Person): Person => (filing.person === null ? person : 'A')

/** The persons a filing covers: both in a joint return, the filing person in a single one. */
const personsOf = (filing: GatheredFiling, g: GatheredYear): Person[] => (filing.person !== null ? [filing.person] : g.input.people.B === null ? ['A'] : ['A', 'B'])

function extraThousandOf(g: GatheredYear, entry: YearHistoryEntry, crossBorder: CrossBorderGroup | null): PersonExtraThousand[] {
  return g.filings.flatMap((filing) => {
    const assessed = filing.facts.assessment ?? {}
    const taxableIncome = assessed.zuVersteuerndesEinkommen
    if (taxableIncome === undefined) return []
    const people = personsOf(filing, g)
    return people.flatMap((person) => {
      const net = entry.netto[person]
      const social = socialOnExtraOf(g.year, person, net, crossBorder)
      const grossEur = net === null ? null : exactValue(net.brutto)
      if (social === null || grossEur === null) return []
      const result = extraThousand({
        year: g.year,
        filingType: filing.person === null ? g.input.filingType : 'einzel',
        taxableIncome,
        churchTaxFactor: churchTaxFactorOf(assessed),
        social,
        provisionDeductionEur: provisionDeductionOf(g, people, person, provisionGrowthOf(g.year, person, grossEur, crossBorder)),
        extraEur: EXTRA_GROSS_CENTS,
      })
      return result === null ? [] : [{ person, result }]
    })
  })
}

const fromBescheid = (amount: number | null, fallback: number | null): { amount: number; source: StepSource } | null =>
  amount !== null ? { amount, source: 'bescheid' } : fallback !== null ? { amount: fallback, source: 'erklaerung' } : null

type WaterfallResult = { readonly waterfall: ReductionWaterfall; readonly missing: null } | { readonly waterfall: null; readonly missing: WaterfallMissing }

const noWaterfall = (missing: WaterfallMissing): WaterfallResult => ({ waterfall: null, missing })

/** The waterfall of a year with one filing whose tariff gives the assessed tax (ADR-0126 §4), or why there is none. */
function waterfallOf(g: GatheredYear, entry: YearHistoryEntry, couples: readonly CoupleComparison[], declared: DeclaredExtras | undefined): WaterfallResult {
  if (g.filings.length !== 1) return noWaterfall('zweiErklaerungen')
  const filing = g.filings[0]!
  const assessed = filing.facts.assessment ?? {}
  const { zuVersteuerndesEinkommen: taxableIncome, festgesetzteSteuer: assessedTax } = assessed
  if (taxableIncome === undefined || assessedTax === undefined) return noWaterfall('ohneWerte')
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
    provision: fromBescheid(assessed.vorsorgeaufwand ?? null, declared?.provisionEur ?? null),
    specialExpenses: fromBescheid(assessed.sonderausgaben ?? null, declared?.specialExpensesEur ?? null),
    extraordinary: fromBescheid(assessed.aussergewoehnlicheBelastungen ?? null, declared?.extraordinaryEur ?? null),
    childAllowance: declared?.childAllowance ?? null,
    splittingSaving: filing.person === null && g.input.filingType === 'zusammen' && couple?.status === 'gerechnet' ? couple.jointSaving : null,
    reduction35a: fromBescheid(assessed.steuerermaessigung35a ?? null, declared?.householdReductionEur ?? null),
  }
  const waterfall = reductionWaterfall(input)
  if (waterfall === null) return noWaterfall('ohneWerte')
  return tariffExplainsAssessedTax(input) ? { waterfall, missing: null } : noWaterfall('tarifWeichtAb')
}

/** The rate's effect for every person with a Swiss wage this year and the year before, at the tariff of the person's filing. */
function exchangeRateOf(g: GatheredYear, crossBorder: CrossBorderGroup | null): PersonExchangeRateEffect[] {
  if (crossBorder === null) return []
  return g.filings.flatMap((filing) => {
    const assessed = filing.facts.assessment ?? {}
    const taxableIncome = assessed.zuVersteuerndesEinkommen
    if (taxableIncome === undefined) return []
    return personsOf(filing, g).flatMap((person) => {
      const row = crossBorder.years.find((r) => r.year === g.year && r.person === person)
      const previous = crossBorder.years.find((r) => r.year === g.year - 1 && r.person === person)
      if (row === undefined || previous === undefined) return []
      const result = exchangeRateEffect({
        year: g.year,
        filingType: filing.person === null ? g.input.filingType : 'einzel',
        taxableIncome,
        churchTaxFactor: churchTaxFactorOf(assessed),
        grossChf: row.grossChf,
        socialChf: row.socialChf,
        pensionChf: row.pensionChf,
        rate: row.rate,
        previousRate: previous.rate,
      })
      return result === null ? [] : [{ person, rate: row.rate, previousRate: previous.rate, result }]
    })
  })
}

/** The exact nets of the year beside themselves in the reference year's prices: one source for both figures (ADR-0126 §3). */
function realNetOf(entry: YearHistoryEntry, cpi: ConsumerPriceIndex | null): PersonRealNet[] {
  if (cpi === null) return []
  const nets: ReadonlyArray<readonly [PersonRealNet['person'], NetFigures | null]> = [
    ['beide', entry.netto.beide],
    ['A', entry.netto.A],
    ['B', entry.netto.B],
  ]
  return nets.flatMap(([person, net]) => {
    const nominalEur = net === null ? null : exactValue(net.netto)
    const real = net === null ? null : realValue(net.netto, entry.year, cpi)
    if (nominalEur === null || real === null || real.tier !== 'bescheid') return []
    return [{ person, nominalEur, realEur: real.value, referenceYear: real.referenceYear }]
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
      const extra = extraThousandOf(g, entry, facts.crossBorder)
      const { waterfall, missing } = waterfallOf(g, entry, facts.couples, facts.declared.get(g.year))
      const minutes = facts.activeMinutes.get(g.year) ?? 0
      return [
        {
          year: g.year,
          realNet: realNetOf(entry, facts.consumerPriceIndex),
          extraThousand: extra,
          waterfall,
          waterfallMissing: missing,
          exchangeRate: exchangeRateOf(g, facts.crossBorder),
          perHour: waterfall === null ? null : { activeMinutes: minutes, savingEur: waterfall.enteredSavingEur, perHourEur: savingPerHour(waterfall.enteredSavingEur, minutes) },
        },
      ]
    })
}

/** The Bescheid's lines the waterfall takes from today's declaration when they are missing. */
const LINES_WITH_FALLBACK = ['vorsorgeaufwand', 'sonderausgaben', 'aussergewoehnlicheBelastungen', 'steuerermaessigung35a'] as const

/**
 * Whether the year's waterfall needs today's declaration: it can have a waterfall at all (one filing with taxable
 * income and tax), and either a line is missing on the Bescheid or the household has children, whose allowance
 * no Bescheid line carries. A Bescheid with all four lines of a household without children needs no estimate.
 */
function needsDeclaration(g: GatheredYear): boolean {
  if (!isAssessedYear(g) || g.filings.length !== 1) return false
  const assessed = g.filings[0]!.facts.assessment ?? {}
  if (assessed.zuVersteuerndesEinkommen === undefined || assessed.festgesetzteSteuer === undefined) return false
  return g.answers.kinder !== 'Nein' || LINES_WITH_FALLBACK.some((line) => assessed[line] === undefined)
}

/** The Bescheid years the analyses read today's declaration for, with the account that keeps it. */
export function yearsNeedingDeclaration(years: readonly GatheredYear[]): Array<{ year: number; dataUserId: string }> {
  return years.filter(needsDeclaration).map((g) => {
    const filing = g.filings[0]!
    const person = filing.person === 'B' ? g.persons.B : g.persons.A
    return { year: g.year, dataUserId: (person ?? g.persons.A).dataUserId }
  })
}
