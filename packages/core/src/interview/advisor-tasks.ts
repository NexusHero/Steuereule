import { asCents, centsFromEuro, majorText } from '../common/cents'
import { commuterAllowanceFrom } from './advisor-simulation'
import type { CaseDigest } from './advisor-types'
import { homeOfficeAllowance } from '../engine/tax-estimate'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters, YEAR_END_LEVER_RULES } from '../math/tax-parameters'
import { calculateHouseholdServicesReduction } from '../domains/household-services'
import { wageTaxAllowance, type WageTaxAllowanceResult } from '../domains/wage-tax-allowance'
import { furtherWorkExpensesEur } from '../domains/work-expenses'

/**
 * Work the owl does on her own initiative instead of answering one question (#501): the savings
 * plan goes through every lever against the whole case, the assessment check compares the tax
 * office's notice with the return. Both are started with a quick action.
 */
export const ADVISOR_TASKS = ['savings-plan', 'assessment-check', 'opening'] as const
export type AdvisorTask = (typeof ADVISOR_TASKS)[number]

/** A way to save tax that the case, as far as the app can see, does not use yet. */
export interface SavingsLever {
  readonly id: string
  readonly label: string
  /** `unused`: the app sees the field empty. `unknown`: the app has no field for it, the owl has to ask. */
  readonly state: 'unused' | 'unknown'
}

/** How far below the lump sum the employee's expenses must be for the „forgotten items“ lever (§ 9a EStG). */
export const LUMP_SUM_NEAR_EUR = YEAR_END_LEVER_RULES.lumpSumNearEur

/**
 * The work-related expenses the case states, without any guess: commute only with distance and
 * workdays, home office days, training, relocation, second household. Null when none is entered.
 */
export function enteredEmployeeExpenses(digest: CaseDigest): number | null {
  const { commuteAndWorkdays: work, catalogExpenses: costs, taxYear } = digest
  const parts: (number | null)[] = [
    work.distanceKm !== null && work.workdays !== null ? commuterAllowanceFrom(work.travelDays ?? Math.max(0, work.workdays - (work.homeOfficeDays ?? 0)), work.distanceKm, taxYear) : null,
    work.claimHomeOffice !== false && work.homeOfficeDays !== null && work.homeOfficeDays > 0 ? homeOfficeAllowance(taxYear, work.homeOfficeDays) : null,
    costs.hasTraining ? (costs.trainingCostsEur ?? null) : null,
    costs.relocationCostsEur,
    costs.doubleHouseholdRentEur,
  ]
  const entered = parts.filter((part): part is number => part !== null)
  return entered.length === 0 ? null : entered.reduce((sum, part) => sum + part, 0)
}

/**
 * What the case does not use yet, read off the digest without a model. The list is what the
 * savings plan works through, so that no lever depends on the model remembering it.
 */
export function unusedSavingsLevers(digest: CaseDigest): readonly SavingsLever[] {
  const levers: SavingsLever[] = []
  const add = (id: string, label: string, state: SavingsLever['state'] = 'unused') => levers.push({ id, label, state })
  const { commuteAndWorkdays: work, catalogExpenses: costs } = digest

  suggestMissingFacts()

  // Expenses just under the lump sum: a few forgotten items lift them over it. Far over it: the
  // wage tax allowance brings the money monthly instead of with the notice.
  const expenses = enteredEmployeeExpenses(digest)
  const lumpSum = isSupportedIncomeTaxYear(digest.taxYear) ? getTaxYearParameters(digest.taxYear).lumpSums.employee : null
  if (expenses !== null && lumpSum !== null && expenses < lumpSum && lumpSum - expenses <= LUMP_SUM_NEAR_EUR) {
    add('pauschale-knapp', `Werbungskosten ${expenses} € knapp unter der Pauschale ${lumpSum} €: nach Vergessenem fragen (Arbeitsmittel, Telefon und Internet, Kontoführung, Gewerkschaft, Bewerbungen)`, 'unknown')
  }
  const allowance = wageTaxAllowanceFromDigest(digest, expenses)
  if (allowance?.kind === 'allowance' && allowance.applicationLimit.met) {
    add(
      'freibetrag-39a',
      `Werbungskosten über der Pauschale, Sonderausgaben und Krankheitskosten zusammen ${majorText(allowance.applicationLimit.testedCent)} €, mehr als die Antragsgrenze von ${majorText(allowance.applicationLimit.limitCent)} €: Lohnsteuer-Freibetrag von ${majorText(allowance.annualCent)} € im Jahr beantragen (§ 39a EStG), Geld jeden Monat statt mit dem Bescheid; mit dem Freibetrag ist die Erklärung Pflicht (§ 46 Abs. 2 Nr. 4 EStG)`,
      'unknown',
    )
  }

  const further = digest.furtherFacts
  if (!further || further.householdServicesEur === null) add('haushaltsnah', 'Handwerker und haushaltsnahe Dienste (§ 35a), auch aus der Nebenkostenabrechnung: nichts angegeben')
  if (!further || further.healthCostsEur === null) add('gesundheit', 'Krankheitskosten: nichts angegeben')
  if (further && further.wageReplacementEur !== null && further.wageReplacementEur > 0) add('progressionsvorbehalt', `Lohnersatz ${further.wageReplacementEur} € unter Progressionsvorbehalt: Nachzahlung möglich${further.wageReplacementEur > 410 ? ', Erklärung ist Pflicht (§ 46 Abs. 2 Nr. 1 EStG)' : ''}, bei Ehegatten Einzelveranlagung prüfen`, 'unknown')

  // § 37 Abs. 3 EStG: the same proposal the prepayment page shows (ADR-0119), never a second calculation.
  const prepayments = digest.prepaymentProposal
  if (prepayments) {
    const [year, month, day] = prepayments.nextDueDate.split('-')
    add(
      'vorauszahlungen-anpassen',
      `${prepayments.kind === 'reduce' ? 'Herabsetzung' : 'Erhöhung'} der Vorauszahlungen ${prepayments.year} von ${prepayments.fixedEur} € auf ${prepayments.targetEur} € beantragen (§ 37 Abs. 3 EStG), nächster Termin ${day}.${month}.${year}; das Schreiben steht auf der Seite Vorauszahlungen${prepayments.projected ? ', Gewinn aus dem Buch aufs Jahr hochgerechnet' : ''}`,
    )
  }

  // The app has no field for these: the owl has to ask.
  add('arbeitsmittel', 'Arbeitsmittel, Telefon und Internet, Kontoführung, Gewerkschaft', 'unknown')
  add('pflege-behinderung', 'Pflege, Behinderung (Pauschbeträge)', 'unknown')
  add('vorjahre', 'Offene Vorjahre: freiwillige Erklärung bis vier Jahre zurück', 'unknown')
  return levers

  function suggestMissingFacts() {
    if (work.distanceKm === null || work.workdays === null) add('arbeitsweg', 'Arbeitsweg: Entfernung oder Arbeitstage fehlen')
    if (work.claimHomeOffice !== false && (work.homeOfficeDays === null || work.homeOfficeDays === 0)) add('homeoffice', 'Homeoffice-Tagespauschale: keine Tage angegeben')
    if (!costs.hasTraining) add('fortbildung', 'Fortbildung: nichts angegeben')
    else if (costs.trainingCostsEur === null || costs.trainingCostsEur === undefined) add('fortbildung-betrag', 'Fortbildung: Kosten fehlen')
    if (costs.donationsEur === null) add('spenden', 'Spenden: nichts angegeben')
    if (costs.selfPaidKvPvEur === null) add('vorsorge', 'Selbst gezahlte Kranken- und Pflegeversicherung: nichts angegeben')
    if (costs.riesterEur === null) add('riester', 'Riester oder Basisrente: nichts angegeben')
    if (costs.relocationCostsEur === null) add('umzug', 'Beruflicher Umzug: nichts angegeben')
    if (costs.doubleHouseholdRentEur === null) add('doppelte-haushaltsfuehrung', 'Doppelte Haushaltsführung: nichts angegeben')
    if (digest.capitalGainEur === null) add('kapital', 'Kapitalerträge: nichts angegeben (Freistellungsauftrag, Günstigerprüfung, Verluste)')
    if (digest.childrenCount > 0) add('kinder', 'Kinder: Betreuungskosten, Schulgeld, Günstigerprüfung, Entlastungsbetrag', 'unknown')
    if (digest.filingStatus === 'zusammen') add('veranlagungsart', 'Veranlagungsart: Zusammen- gegen Einzelveranlagung rechnen', 'unknown')
    if (digest.crossBorder.isCrossBorderCh) add('grenzgaenger', 'Grenzgänger: Quellensteuer, AHV, Pensionskasse, Krankenversicherung, Vorauszahlungen des Jahres (Kachel Vorauszahlungen)', 'unknown')
    if (digest.rentalObjectsCount > 0) add('vermietung', 'Vermietung: AfA, Erhaltungsaufwand verteilen, alle Werbungskosten', 'unknown')
  }
}

/**
 * The Freibetrag of § 39a EStG the case's figures support, by the same core rule as the app (#650): the
 * entered Werbungskosten with the further ones of the commute mask, donations and childcare as
 * Sonderausgaben, health costs as agB and the § 35a reduction (as craftsmen costs, the lower cap, while the
 * kind is not known). Rental losses and the Behinderten-Pauschbetrag stay out: the digest has no year of
 * acquisition and no Grad der Behinderung. The months depend on the day of the application, which the owl
 * asks; the annual amount does not. Null for a year outside the tax parameters.
 */
function wageTaxAllowanceFromDigest(digest: CaseDigest, enteredExpenses: number | null): WageTaxAllowanceResult | null {
  const year = digest.taxYear
  if (!isSupportedIncomeTaxYear(year)) return null
  const { catalogExpenses: costs, furtherFacts: further, lstbPersonA } = digest
  const workExpensesCent = asCents(centsFromEuro(enteredExpenses ?? 0) + centsFromEuro(furtherWorkExpensesEur(costs.workExpenses)))
  const wage = lstbPersonA.grossWageEur === null ? null : centsFromEuro(lstbPersonA.grossWageEur)
  const lumpSum = centsFromEuro(getTaxYearParameters(year).lumpSums.employee)
  const health = further?.healthCostsEur ?? null
  const household = further?.householdServicesEur ?? null
  const reduction = household === null ? null : calculateHouseholdServicesReduction({ year, minijobEur: 0, servicesEur: 0, craftsmenEur: household })
  return wageTaxAllowance({
    year,
    persons: digest.filingStatus === 'zusammen' ? [{ workExpensesCent }, { workExpensesCent: asCents(0) }] : [{ workExpensesCent }],
    specialExpensesCent: asCents(centsFromEuro(costs.donationsEur ?? 0) + centsFromEuro(costs.childcareDeductionEur ?? 0)),
    extraordinaryBurdens: health === null || wage === null ? null : { expensesCent: centsFromEuro(health), gdeCent: asCents(Math.max(0, wage - Math.max(workExpensesCent, lumpSum))), childrenBracket: digest.childrenCount >= 3 ? '3+' : digest.childrenCount >= 1 ? '1-2' : '0' },
    rentalObjects: [],
    householdServicesReductionCent: centsFromEuro(reduction?.totalReductionEur ?? 0),
    childrenWithoutChildBenefit: 0,
    applicationDate: `${String(year)}-01-01`,
    wageCent: wage,
    basis: 'angabe',
  })
}

/** What the tax office's notice says against the return, without anything that names a person. */
export interface AdvisorAssessmentBrief {
  /** False while the user has not entered the notice. */
  readonly recorded: boolean
  readonly status: string
  readonly deviations: readonly { readonly field: string; readonly assessedEur: number; readonly calculatedEur: number; readonly differenceEur: number }[]
  /** The comparison is partial because the return is not complete. */
  readonly calculationIncomplete: boolean
  /** Days left for an objection; null without a notice date. */
  readonly appealDaysLeft: number | null
}
