import { type Cents, asCents, WHOLE_EURO, centsFromEuro, euroFromCents, ceilToUnit } from '../common/cents'

/**
 * Werbungskosten beyond the commute and the home office (ADR-0076), per person: professional bodies
 * (Kz 310), work tools and typical work clothing (Kz 320), account fees and other expenses (Kz 380).
 * Exact receipt amounts until the annual field is complete. The estimate adds them to the commute and home-office allowances
 * and compares the total with the Arbeitnehmer-Pauschbetrag as before.
 */
export interface WorkExpenseAmounts<Amount extends number = number> {
  readonly professionalBodiesEur?: Amount | null | undefined
  readonly workEquipmentEur?: Amount | null | undefined
  readonly accountFeesEur?: Amount | null | undefined
  readonly otherWorkExpensesEur?: Amount | null | undefined
}

/** § 9 EStG expenses. ESt 1 A instructions for 2025, p. 5, require rounding in the filer's favour
 * in whole-euro boxes. Only round completed lines. See the 2024 and 2025 instructions in TAX-MONEY.md. */
export function workExpenseCents(value: Cents | null | undefined): Cents {
  return ceilToUnit(value ?? asCents(0), WHOLE_EURO)
}

/** @pure-helper The same four completed expense lines as the printed tax return. */
export function furtherWorkExpenseCents(x: WorkExpenseAmounts<Cents> | null | undefined): Cents {
  return asCents(workExpenseCents(x?.professionalBodiesEur) + workExpenseCents(x?.workEquipmentEur) +
    workExpenseCents(x?.accountFeesEur) + workExpenseCents(x?.otherWorkExpensesEur))
}

/** The tax offices accept 16 € account fees a year without proof. */
export const ACCOUNT_FEES_FLAT_RATE_EUR = 16

/** @pure-helper Converts a completed expense line to whole euros for the return and estimate. */
export function workExpenseLine(value: number | null | undefined): number {
  return euroFromCents(workExpenseCents(centsFromEuro(value ?? 0)))
}

/** Kz 380: account fees and other further Werbungskosten together. */
export function furtherWorkExpensesKz380(x: WorkExpenseAmounts | null | undefined): number {
  return workExpenseLine(x?.accountFeesEur) + workExpenseLine(x?.otherWorkExpensesEur)
}

/** All further Werbungskosten of a person in whole euros (Kz 310 + 320 + 380). */
export function furtherWorkExpensesEur(x: WorkExpenseAmounts | null | undefined): number {
  if (!x) return 0
  return workExpenseLine(x.professionalBodiesEur) + workExpenseLine(x.workEquipmentEur) + furtherWorkExpensesKz380(x)
}
