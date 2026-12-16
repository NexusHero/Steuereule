import { asCents, sumEuroAmounts, centsFromEuro, euroFromCents, type Cents } from '../common/cents'
import { amountFromAnswer, type Answers } from './answers'
import { gatedIncomeTypes, type IncomeType } from './income-types'
import { validCertificateAmount, wageTaxCertificateStatus, type WageTaxCertificateData } from './lstb'
import { deductibleBasicProvision, healthInsuranceFromAnswers } from './health-insurance'

/** The interview-catalogue-derived figures for the Angestellte case, already categorised into where they belong in the fold. */
export interface EmployeeAnswerFigures {
  readonly sideJobGross: number
  readonly relocationCosts: number
  /** Costs of professional training the user paid themselves (#476). */
  readonly trainingCosts: number
  readonly donations: number
  readonly healthCareContributions: number
  readonly riester: number
  readonly doubleHouseholdRent: number
  readonly severanceAmount: number
  readonly wageReplacementAmount: number
}

export function employeeFromAnswers(answers: Answers): EmployeeAnswerFigures {
  const amount = (value: string | undefined) => amountFromAnswer(value) ?? 0
  const sideJob = answers.nebenjob === 'Midijob' || answers.nebenjob === 'Nebenjob' ? amount(answers['nebenjob-brutto']) : 0
  return {
    sideJobGross: sideJob,
    relocationCosts: answers.umzug === 'Ja' ? amount(answers['umzug-kosten']) : 0,
    trainingCosts: answers.fortbildung === 'Ja' ? amount(answers['fortbildung-kosten']) : 0,
    donations: answers.spenden === 'Ja' ? amount(answers['spenden-betrag']) : 0,
    healthCareContributions: deductibleBasicProvision(healthInsuranceFromAnswers(answers)),
    riester: answers.riester === 'Ja' ? amount(answers['riester-betrag']) : 0,
    doubleHouseholdRent: answers.dhf === 'Ja' ? amount(answers['dhf-miete']) : 0,
    severanceAmount: answers.abfindung === 'Ja' ? amount(answers['abfindung-betrag']) : 0,
    wageReplacementAmount: answers.lohnersatz === 'Ja' ? amount(answers['lohnersatz-betrag']) : 0,
  }
}

export interface EmployeeInputs {
  readonly income: number
  readonly incomeRelatedExpenses: number
  readonly specialExpenses: number
  readonly openItems: number
  readonly conflicts: number
  readonly gated: readonly IncomeType[]
}

export type EmployeeStatus =
  | { readonly kind: 'bestimmt'; readonly einnahmen: number; readonly werbungskosten: number; readonly specialExpenses: number; readonly netIncome: number }
  | {
      readonly kind: 'offen'
      readonly einnahmen: number
      readonly werbungskosten: number
      readonly specialExpenses: number
      readonly netIncome: number
      readonly openItems: number
      readonly conflicts: number
      readonly gated: readonly IncomeType[]
    }

function validate(inputs: EmployeeInputs): void {
  if (![inputs.income, inputs.incomeRelatedExpenses, inputs.specialExpenses].every(validCertificateAmount)) {
    throw new RangeError('Expected non-negative amounts in euros and cents')
  }
  if (![inputs.openItems, inputs.conflicts].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new RangeError('Expected non-negative counts')
  }
}

export function calculateEmployeeStatus(inputs: EmployeeInputs): EmployeeStatus {
  validate(inputs)
  const netIncome = Math.max(0, sumEuroAmounts(inputs.income, -inputs.incomeRelatedExpenses))
  const open = inputs.openItems > 0 || inputs.conflicts > 0 || inputs.gated.length > 0
  if (!open) {
    return {
      kind: 'bestimmt',
      einnahmen: inputs.income,
      werbungskosten: inputs.incomeRelatedExpenses,
      specialExpenses: inputs.specialExpenses,
      netIncome,
    }
  }
  return {
    kind: 'offen',
    einnahmen: inputs.income,
    werbungskosten: inputs.incomeRelatedExpenses,
    specialExpenses: inputs.specialExpenses,
    netIncome,
    openItems: inputs.openItems,
    conflicts: inputs.conflicts,
    gated: inputs.gated,
  }
}

/** The ONE fold from the readable Angestellte facts → every numeric input both the Cockpit spanne AND the Plausibilitäts-Prüfung need. */
export interface EmployeeFacts {
  readonly einnahmen: number
  readonly werbungskosten: number
  readonly specialExpenses: number
  readonly openItems: number
  readonly conflicts: number
  readonly gated: readonly IncomeType[]
  readonly recordedNotCalculated: number
}

export function employeeFromData(data: WageTaxCertificateData, answers: Answers): EmployeeFacts {
  const numbers = employeeFromAnswers(answers)
  const income = employeeIncome(data, answers, centsFromEuro, centsFromEuro(numbers.sideJobGross))
  return {
    ...income, einnahmen: euroFromCents(income.einnahmen),
    werbungskosten: numbers.relocationCosts + numbers.trainingCosts,
    specialExpenses: numbers.donations + numbers.healthCareContributions + numbers.riester,
    // Wage replacement benefits are priced by the estimate (§ 32b EStG, UX review K3), so they are not listed here.
    recordedNotCalculated: numbers.doubleHouseholdRent + numbers.severanceAmount,
  }
}

/** @pure-helper The income and completeness used in an assessment, with wages already in cents. */
export function employeeIncomeCents(data: WageTaxCertificateData<Cents>, answers: Answers, sideGross: Cents) {
  return employeeIncome(data, answers, asCents, sideGross)
}

function employeeIncome<T extends number>(data: WageTaxCertificateData<T>, answers: Answers, cents: (amount: T) => Cents, sideGross: Cents) {
  const state = wageTaxCertificateStatus(data)
  const employed = answers.job === 'Angestellt' || answers.job === 'Beides'
  const gross = employed && data.bruttoarbeitslohn.kind === 'erfasst' ? cents(data.bruttoarbeitslohn.value) : 0
  const sideJob = answers.nebenjob === 'Midijob' || answers.nebenjob === 'Nebenjob'
  const additional = sideJob ? sideGross : 0
  const open = employed && state.kind === 'unvollstaendig' ? state.open.length + state.unclear.length : 0
  return {
    einnahmen: asCents(gross + additional),
    openItems: open + (sideJob && additional === 0 ? 1 : 0),
    conflicts: employed && state.kind === 'widerspruch' ? state.conflicts.length : 0,
    gated: gatedIncomeTypes(answers),
  }
}
