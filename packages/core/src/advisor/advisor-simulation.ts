import { euroFromCents } from '../common/cents'
import { commuterAllowance as allowanceForWay } from '../common/workdays'
import { fieldSpec, validateFieldValue } from '../interview/field-catalog'
// The owl's allowance math and the deterministic before/after refund simulator: what a draft would
// change in the refund, computed from what the case states and nothing assumed.
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { homeOfficeAllowance as computeHomeOfficeAllowance } from '../engine/tax-estimate'
import { getTaxYearParameters } from '../math/tax-parameters'
import { ANNUAL_AVERAGE_RATES } from '../domains/exchange-rate'
import { furtherWorkExpensesEur, type WorkExpenseAmounts } from '../domains/work-expenses'
import { taxEstimateEmployee } from '../engine/tax-estimate'
import type { CaseDigest } from './advisor-types'
import type { Screen } from '../interview/marking'

/** The commute mask's further Werbungskosten the owl can draft (ADR-0076). */
const WORK_EXPENSE_FIELDS: ReadonlySet<string> = new Set(['professionalBodiesEur', 'workEquipmentEur', 'accountFeesEur', 'otherWorkExpensesEur'])

/**
 * Entfernungspauschale for the commute days at the year's rates (§ 9 Abs. 1 Nr. 4 EStG). Null for a
 * year without tax parameters: no other year's rule is applied in its place.
 */
export function commuterAllowanceFrom(workdays: number, distanceKm: number, taxYear: number, withCar = true): number | null {
  if (!isSupportedIncomeTaxYear(taxYear)) return null
  if (workdays <= 0 || distanceKm <= 0) return 0
  return allowanceForWay({ year: taxYear, oneWayKm: distanceKm, days: workdays, withCar })
}

/** The home-office days an interview answer stands for; null when that needs the workdays and they are not entered. */
function homeOfficeDaysForAnswer(answer: string | null, workdays: number | null, maxDays: number): number | null {
  if (answer === '1–2 Tage pro Woche') return workdays === null ? null : Math.min(Math.round(workdays * 0.3), maxDays)
  if (answer === 'Fast immer') return workdays === null ? null : Math.min(workdays, maxDays)
  return 0
}

/**
 * Commute and home-office allowances from what the user entered: no assumed distance, no assumed
 * days, no other year's limits (ADR-0067 §11). A figure that needs an input the case lacks is null.
 */
export interface WorkAllowances {
  /** Workdays minus home-office days; null while the workdays or the home-office days are unknown. */
  readonly commuteDays: number | null
  /** Entfernungspauschale for the days at the workplace; null while the distance or the days are missing. */
  readonly commuteEur: number | null
  /** Stated or derived from the interview answer, capped by the year's maximum; null while unknown. */
  readonly homeOfficeDays: number | null
  /** Homeoffice-Tagespauschale, capped by the year's maximum; null while the days or the year's limits are unknown. */
  readonly homeOfficeEur: number | null
}

export function workAllowancesOf(digest: CaseDigest): WorkAllowances {
  if (!isSupportedIncomeTaxYear(digest.taxYear)) return { commuteDays: null, commuteEur: null, homeOfficeDays: null, homeOfficeEur: null }
  const { homeOffice } = getTaxYearParameters(digest.taxYear)
  const work = digest.commuteAndWorkdays
  const derivedDays = work.homeOfficeDays ?? homeOfficeDaysForAnswer(work.homeOfficeAnswer, work.workdays, homeOffice.maxDays)
  const homeOfficeDays = derivedDays === null ? null : Math.min(derivedDays, homeOffice.maxDays)
  if (work.savedAllowance) {
    const saved = work.savedAllowance
    return { commuteDays: saved.commuteDays, commuteEur: euroFromCents(saved.commuteCents), homeOfficeDays, homeOfficeEur: euroFromCents(saved.homeOfficeCents) }
  }
  const commuteDays = work.travelDays ?? (work.workdays === null || derivedDays === null ? null : Math.max(0, work.workdays - derivedDays))
  const transport = work.meansOfTransport?.transport
  const unpriced = work.storedWays === 2 || (work.storedWays === 1 && transport == null)
  return {
    commuteDays,
    commuteEur: unpriced || work.distanceKm === null || commuteDays === null ? null : commuterAllowanceFrom(commuteDays, work.distanceKm, digest.taxYear, transport == null || transport === 'pkw'),
    homeOfficeDays,
    homeOfficeEur: work.claimHomeOffice === false ? 0 : homeOfficeDays === null ? null : computeHomeOfficeAllowance(digest.taxYear, homeOfficeDays),
  }
}

/** An input the simulation needs and the case does not hold yet. The simulation never assumes one. */
export type SimulationInput =
  | 'tax-year'
  | 'gross-wage'
  | 'wage-tax'
  | 'social-security'
  | 'workdays'
  | 'distance'
  | 'gross-wage-chf'
  | 'withholding-tax-chf'
  | 'chf-exchange-rate'
  | 'riester-allowances'
  | 'second-home-period'
  | 'retirement-provision'

/** How the advisor names a missing input to the user (UI copy, German). */
export const SIMULATION_INPUT_LABELS: Readonly<Record<SimulationInput, string>> = {
  'tax-year': 'die Steuerwerte dieses Steuerjahres',
  'gross-wage': 'Bruttoarbeitslohn',
  'wage-tax': 'einbehaltene Lohnsteuer',
  'social-security': 'Sozialversicherungsbeiträge',
  workdays: 'Arbeitstage',
  distance: 'einfache Entfernung zur Arbeit',
  'gross-wage-chf': 'Bruttolohn laut Lohnausweis',
  'withholding-tax-chf': 'Schweizer Quellensteuer',
  'chf-exchange-rate': 'Wechselkurs CHF/EUR des Jahres',
  'riester-allowances': 'Förderberechtigung, Zulagen und Günstigerprüfung für Riester',
  'second-home-period': 'Zeitraum, Land und anerkannte Kosten der Zweitwohnung',
  'retirement-provision': 'Beiträge zur Altersvorsorge laut Lohnausweis',
}

/**
 * The result of a before/after simulation. `computed`: both refunds come from the engine with the
 * stated inputs only. `not-computable`: an input is missing; `missing` names it and no euro figure exists.
 */
export type AdvisorFieldSimulation =
  | {
      readonly kind: 'computed'
      readonly previousValue: string | null
      readonly beforeRefundEur: number
      readonly afterRefundEur: number
      readonly deltaEur: number
    }
  | {
      readonly kind: 'not-computable'
      readonly previousValue: string | null
      readonly missing: readonly SimulationInput[]
    }

type RefundBaseline = { readonly kind: 'computed'; readonly refundEur: number } | { readonly kind: 'not-computable'; readonly missing: readonly SimulationInput[] }

/** Fields that move days between the commute and home office: their effect depends on the distance. */
const DAY_SPLIT_FIELDS: ReadonlySet<string> = new Set(['interview:homeoffice', 'interview:tage', 'commute:homeOfficeDays'])

/**
 * The refund of a Swiss cross-border commuter needs the Anlage N-Gre figures: the Swiss wage, the
 * withholding tax, the year's CHF rate and the pension contributions. The digest carries no pension
 * contributions (the estimate derives them from the whole Lohnausweis), so the simulation names them
 * as missing rather than taking a share of the wage.
 */
function crossBorderMissing(digest: CaseDigest): readonly SimulationInput[] {
  const ch = digest.crossBorder
  return [
    ...(ch.grossWageChf === null ? (['gross-wage-chf'] as const) : []),
    ...(ch.withholdingTaxChf === null ? (['withholding-tax-chf'] as const) : []),
    ...(ANNUAL_AVERAGE_RATES[digest.taxYear] === undefined ? (['chf-exchange-rate'] as const) : []),
    'retirement-provision',
  ]
}

// Only what the user actually stated counts. A flat guess once overstated the refund (#476).
function declaredWorkExpenses(expenses: CaseDigest['catalogExpenses']): number {
  const training = expenses.hasTraining ? (expenses.trainingCostsEur ?? 0) : 0
  return training + furtherWorkExpensesEur(expenses.workExpenses) + (expenses.relocationCostsEur ?? 0)
}

/**
 * The refund midpoint of the engine's estimate from what the case states. An unknown distance counts
 * as no commute, as in the app's estimate, unless the simulated change depends on it.
 */
function refundBaseline(digest: CaseDigest, needsDistance: boolean): RefundBaseline {
  if (!isSupportedIncomeTaxYear(digest.taxYear)) return { kind: 'not-computable', missing: ['tax-year'] }
  if (digest.crossBorder.isCrossBorderCh) return { kind: 'not-computable', missing: crossBorderMissing(digest) }
  const { homeOffice } = getTaxYearParameters(digest.taxYear)
  const { grossWageEur, wageTaxEur, socialSecurityEur } = digest.lstbPersonA
  const work = digest.commuteAndWorkdays
  const commutes = work.distanceKm !== null && work.distanceKm > 0
  const homeOfficeDays = work.homeOfficeDays ?? homeOfficeDaysForAnswer(work.homeOfficeAnswer, work.workdays, homeOffice.maxDays)
  const missing: SimulationInput[] = []
  if (grossWageEur === null) missing.push('gross-wage')
  if (wageTaxEur === null) missing.push('wage-tax')
  if (socialSecurityEur === null) missing.push('social-security')
  if (work.workdays === null && (commutes || homeOfficeDays === null)) missing.push('workdays')
  if (work.distanceKm === null && needsDistance) missing.push('distance')
  if (missing.length > 0 || grossWageEur === null || wageTaxEur === null || socialSecurityEur === null || homeOfficeDays === null) {
    return { kind: 'not-computable', missing }
  }

  const allowances = workAllowancesOf(digest)
  if (commutes && allowances.commuteEur === null) return { kind: 'not-computable', missing: ['workdays'] }
  const commuterAllowance = allowances.commuteEur ?? 0
  const otherExpenses = (allowances.homeOfficeEur ?? 0) + declaredWorkExpenses(digest.catalogExpenses)

  const est = taxEstimateEmployee({
    year: digest.taxYear,
    bruttoarbeitslohn: grossWageEur,
    lohnsteuer: wageTaxEur,
    sozialversicherung: socialSecurityEur,
    commuterAllowance,
    otherIncomeRelatedExpenses: otherExpenses,
    donations: digest.catalogExpenses.donationsEur ?? 0,
    childcareDeductionEur: digest.catalogExpenses.childcareDeductionEur ?? 0,
    selfPaidKvPv: digest.catalogExpenses.selfPaidKvPvEur ?? 0,
  })
  if (est.kind !== 'spanne') return { kind: 'not-computable', missing: [] }
  return { kind: 'computed', refundEur: Math.round((est.result.from + est.result.to) / 2) }
}

/** The stored value of a field as the digest holds it; null when it is not entered or the digest does not carry it. */
export function readCurrentValueFromDigest(digest: CaseDigest, screen: Screen, field: string): string | null {
  if (screen === 'interview') return interviewValue(digest, field)
  if (screen === 'lstb') {
    if (field === 'bruttoarbeitslohn') return digest.lstbPersonA.grossWageEur !== null ? String(digest.lstbPersonA.grossWageEur) : null
    if (field === 'lohnsteuer') return digest.lstbPersonA.wageTaxEur !== null ? String(digest.lstbPersonA.wageTaxEur) : null
    if (field === 'sozialversicherung') return digest.lstbPersonA.socialSecurityEur !== null ? String(digest.lstbPersonA.socialSecurityEur) : null
  }
  if (screen === 'commute') {
    if (field === 'oneWayKm') return digest.commuteAndWorkdays.distanceKm !== null ? String(digest.commuteAndWorkdays.distanceKm) : null
    if (field === 'claimHomeOffice') return digest.commuteAndWorkdays.claimHomeOffice == null ? null : String(digest.commuteAndWorkdays.claimHomeOffice)
    if (field === 'homeOfficeDays') return digest.commuteAndWorkdays.homeOfficeDays !== null ? String(digest.commuteAndWorkdays.homeOfficeDays) : null
    if (WORK_EXPENSE_FIELDS.has(field)) {
      const value = digest.catalogExpenses.workExpenses?.[field as keyof WorkExpenseAmounts]
      return value === null || value === undefined ? null : String(value)
    }
  }
  if (screen === 'chLohnausweis') {
    if (field === 'krankenkasseChf') return digest.crossBorder.healthInsuranceChf !== null ? String(digest.crossBorder.healthInsuranceChf) : null
    if (field === 'krankentaggeldChf') return digest.crossBorder.dailySicknessBenefitChf !== null ? String(digest.crossBorder.dailySicknessBenefitChf) : null
    if (field === 'saeule3aChf') return digest.crossBorder.pillar3aChf !== null ? String(digest.crossBorder.pillar3aChf) : null
  }
  return null
}

function candidateNumber(screen: Screen, field: string, value: string): number | null {
  const kind = fieldSpec(screen, field)?.value
  if (kind?.kind === 'decimal' && kind.money) {
    const candidate = validateFieldValue(screen, field, value.replace(/^-/, ''))
    if (!candidate.ok) return null
    return value.startsWith('-') ? 0 : Number(candidate.value)
  }
  const whole = Number.parseInt(value.replace(/[^\d-]/g, ''), 10)
  return Number.isFinite(whole) ? whole : 0
}

/** The digest with one field set to a draft's value; a field the digest does not carry leaves it unchanged. */
export function applyCandidateToDigest(digest: CaseDigest, screen: Screen, field: string, newValue: string): CaseDigest {
  // A change of route or attendance invalidates the prices of the saved mask.
  const { savedAllowance: _saved, ...attendance } = digest.commuteAndWorkdays
  const parsedNum = candidateNumber(screen, field, newValue)
  if (parsedNum === null) return digest

  if (screen === 'lstb') {
    if (field === 'bruttoarbeitslohn') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, grossWageEur: Math.max(0, parsedNum) } }
    }
    if (field === 'lohnsteuer') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, wageTaxEur: Math.max(0, parsedNum) } }
    }
    if (field === 'sozialversicherung') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, socialSecurityEur: Math.max(0, parsedNum) } }
    }
  }
  if (screen === 'commute') {
    if (WORK_EXPENSE_FIELDS.has(field)) {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, workExpenses: { ...digest.catalogExpenses.workExpenses, [field]: Math.max(0, parsedNum) } },
      }
    }
    if (field === 'oneWayKm') {
      return {
        ...digest,
        commuteAndWorkdays: { ...attendance, distanceKm: Math.max(0, parsedNum) },
      }
    }
    if (field === 'claimHomeOffice') return { ...digest, commuteAndWorkdays: { ...attendance, claimHomeOffice: newValue === 'true' } }
    if (field === 'homeOfficeDays') {
      return {
        ...digest,
        commuteAndWorkdays: { ...attendance, homeOfficeDays: Math.max(0, parsedNum) },
      }
    }
  }
  if (screen === 'interview') {
    if (field === 'spenden-betrag') {
      return { ...digest, catalogExpenses: { ...digest.catalogExpenses, donationsEur: parsedNum } }
    }
    if (field === 'homeoffice') {
      // Without the year's maximum or, for a weekly share, the workdays the days stay open.
      const maxDays = isSupportedIncomeTaxYear(digest.taxYear) ? getTaxYearParameters(digest.taxYear).homeOffice.maxDays : null
      return {
        ...digest,
        commuteAndWorkdays: {
          ...attendance,
          homeOfficeAnswer: newValue,
          homeOfficeDays: maxDays === null ? null : homeOfficeDaysForAnswer(newValue, digest.commuteAndWorkdays.workdays, maxDays),
        },
      }
    }
    if (field === 'weg') {
      return {
        ...digest,
        commuteAndWorkdays: { ...attendance, distanceKm: parsedNum },
      }
    }
    if (field === 'tage') {
      return {
        ...digest,
        commuteAndWorkdays: { ...attendance, workdays: parsedNum },
      }
    }
    if (field === 'fortbildung-kosten') {
      // An amount only makes sense with the question answered „Ja“; a draft carries both.
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, hasTraining: true, trainingCostsEur: parsedNum },
      }
    }
    if (field === 'fortbildung') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, hasTraining: newValue === 'Ja' },
      }
    }
    if (field === 'umzug-kosten') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, relocationCostsEur: parsedNum },
      }
    }
    if (field === 'dhf-miete') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, doubleHouseholdRentEur: parsedNum },
      }
    }
    if (field === 'riester-betrag') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, riesterEur: parsedNum },
      }
    }
  }
  if (screen === 'chLohnausweis') {
    if (field === 'krankenkasseChf') {
      return {
        ...digest,
        crossBorder: { ...digest.crossBorder, healthInsuranceChf: parsedNum },
      }
    }
    if (field === 'krankentaggeldChf') {
      return {
        ...digest,
        crossBorder: { ...digest.crossBorder, dailySicknessBenefitChf: parsedNum },
      }
    }
  }
  return digest
}

/**
 * Deterministic tax delta simulator ("Vorher/Nachher-Simulationsrechner"): the engine's refund
 * midpoint before and after the change. It never guesses an input: while the wage, the workdays,
 * the distance (for a change that moves days), the CHF figures or the year's parameters are
 * missing, the result is `not-computable` and names them, with no euro figure.
 */
export function simulateAdvisorFieldDelta(digest: CaseDigest, screen: Screen, field: string, newValue: string): AdvisorFieldSimulation {
  const previousValue = readCurrentValueFromDigest(digest, screen, field)
  // Neither a monthly rent nor a Riester contribution is an annual deduction.
  if (screen === 'interview' && field === 'riester-betrag') return { kind: 'not-computable', previousValue, missing: ['riester-allowances'] }
  if (screen === 'interview' && field === 'dhf-miete') return { kind: 'not-computable', previousValue, missing: ['second-home-period'] }
  const needsDistance = DAY_SPLIT_FIELDS.has(`${screen}:${field}`)
  const before = refundBaseline(digest, needsDistance)
  const after = refundBaseline(applyCandidateToDigest(digest, screen, field, newValue), needsDistance)
  if (before.kind === 'computed' && after.kind === 'computed') {
    return { kind: 'computed', previousValue, beforeRefundEur: before.refundEur, afterRefundEur: after.refundEur, deltaEur: after.refundEur - before.refundEur }
  }
  const missing = [...new Set([...(before.kind === 'not-computable' ? before.missing : []), ...(after.kind === 'not-computable' ? after.missing : [])])]
  return { kind: 'not-computable', previousValue, missing }
}

/** What a draft card carries of a simulation: its figures, or the open effect with the missing inputs in words. */
export interface SimulatedDraftEffect {
  readonly beforeRefundEur: number
  readonly afterRefundEur: number
  readonly deltaEur: number
  readonly effect?: 'not-computable' | undefined
  readonly effectHint?: string | undefined
}

/** The sentence that tells the user which inputs a euro effect still needs (UI copy, German). */
export function missingInputsHint(missing: readonly SimulationInput[]): string {
  if (missing.length === 0) return 'Die Wirkung lässt sich gerade nicht berechnen.'
  return `Die Wirkung lässt sich noch nicht berechnen, dafür fehlt: ${missing.map((input) => SIMULATION_INPUT_LABELS[input]).join(', ')}.`
}

/**
 * The draft fields of a simulation. A computed one keeps its figures without an `effect` (the
 * approximation of the path without a database, ADR-0066); an open one has 0 € and says what is missing.
 */
export function simulatedDraftEffect(sim: AdvisorFieldSimulation): SimulatedDraftEffect {
  if (sim.kind === 'computed') return { beforeRefundEur: sim.beforeRefundEur, afterRefundEur: sim.afterRefundEur, deltaEur: sim.deltaEur }
  return { beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, effect: 'not-computable', effectHint: missingInputsHint(sim.missing) }
}

function interviewValue(digest: CaseDigest, field: string): string | null {
  if (field === 'spenden-betrag') return digest.catalogExpenses.donationsEur !== null ? String(digest.catalogExpenses.donationsEur) : null
  if (field === 'gesundheit-betrag') {
    const health = digest.furtherFacts?.healthCostsEur
    return health !== null && health !== undefined ? String(health) : null
  }
  if (field === 'spenden') return digest.catalogExpenses.donationsEur && digest.catalogExpenses.donationsEur > 0 ? 'Ja' : 'Nein'
  if (field === 'homeoffice') return digest.commuteAndWorkdays.homeOfficeAnswer
  if (field === 'weg') return digest.commuteAndWorkdays.distanceKm !== null ? String(digest.commuteAndWorkdays.distanceKm) : null
  if (field === 'tage') return digest.commuteAndWorkdays.workdays !== null ? String(digest.commuteAndWorkdays.workdays) : null
  if (field === 'fortbildung') return digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein'
  if (field === 'fortbildung-kosten') {
    const costs = digest.catalogExpenses.trainingCostsEur
    return costs !== null && costs !== undefined ? String(costs) : null
  }
  if (field === 'umzug-kosten') return digest.catalogExpenses.relocationCostsEur !== null ? String(digest.catalogExpenses.relocationCostsEur) : null
  if (field === 'dhf-miete') return digest.catalogExpenses.doubleHouseholdRentEur !== null ? String(digest.catalogExpenses.doubleHouseholdRentEur) : null
  if (field === 'riester-betrag') return digest.catalogExpenses.riesterEur !== null ? String(digest.catalogExpenses.riesterEur) : null
  return null
}
