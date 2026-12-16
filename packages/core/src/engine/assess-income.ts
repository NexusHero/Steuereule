// One calculation from the Einkünfte to the income tax and the Solidaritätszuschlag, for a single person and
// for a couple assessed together. Until 2026-12-02 tax-estimate.ts and married-estimate.ts each carried this
// chain; they differed only where the statute does, and that is what the caller passes in here: the filing
// (tariff, exemption limit, loss limits, § 33 brackets), the persons, the relief of a single parent and the
// children whose allowance is compared with the Kindergeld. What a profile is made of (wage, pension, Swiss
// wage), the church tax and the credits stay with the two estimates.
import { tariffEuros, sumCents } from './estimate-money'
import { asCents, floorRateCents, WHOLE_EURO, roundHalfUp, type Cents } from '../common/cents'
import { DONATION_LIMITS } from '../math/tax-parameters'
import type { Range } from '../common/range'
import { withSpecialTariffsCents, type SpecialTariffFacts } from '../domains/business/special-tariffs'
import type { BurdenChildrenBracket } from '../domains/extraordinary-burdens'

import { incomeTax as basicTariff, soliExemptionLimits, soliOnFlatTax, solidaritaetszuschlagInCents, splittingTariff, type IncomeTaxYear } from '../math/tarif'
import { creditedCents, businessTotal, creditPersonCents, lossesInCents, type BusinessIncome, type LossCarry } from './business-income'
import { extraordinaryBurdenDeduction } from './estimate-parts'

/** One child's side of the comparison of § 31 Satz 4 EStG. */
export interface ChildAllowanceClaim<M extends number = number> {
  /** The allowances of § 32 Abs. 6 EStG for the months the child counts. */
  readonly allowanceEur: M
  /** The Kindergeld claim for the same months. */
  readonly childBenefitEur: M
}

export interface AssessmentInput {
  readonly year: IncomeTaxYear
  /** `zusammen`: § 26b EStG, splitting tariff and doubled limits. */
  readonly filing: 'einzel' | 'zusammen'
  /** The persons, A first: the Einkünfte from wage or pension after Werbungskosten, and the Gewinneinkünfte. */
  readonly people: readonly { readonly incomeEur: Cents; readonly business: BusinessIncome<Cents> | undefined }[]
  /** § 21 EStG; not split between spouses, it counts as the first person's (a known limit for § 35 and the church tax shares). */
  readonly rentalSurplusEur: Cents
  /** § 24b EStG; 0 for a couple and for a person who is not a single parent. */
  readonly singleParentReliefEur: Cents
  readonly losses: LossCarry<Cents> | undefined
  readonly healthExpensesCent: Cents | undefined
  readonly childrenBracket: BurdenChildrenBracket
  /** The Vorsorge deduction; a range while the lines of the certificate are not known (ADR-0094). */
  readonly provision: Range<Cents>
  readonly specialExpensesEur: Cents
  readonly donationsEur: Cents
  readonly specialExpensesLumpSum: Cents
  readonly turnoverAndPayrollEur?: Cents | undefined
  /** § 34 and § 34a EStG of all persons together. */
  readonly special: SpecialTariffFacts<Cents> | undefined
  /** § 32b EStG: the tax-free income that sets the rate; 0 = the plain tariff. */
  readonly progressionEur: Cents
  /** The children whose allowance is compared with the Kindergeld, the oldest first; none where the estimate makes no comparison. */
  readonly childClaims: readonly ChildAllowanceClaim<Cents>[]
  /** § 35a EStG. */
  readonly householdReductionEur: Cents
  /** § 32d Abs. 1 EStG: the flat tax on capital income the return taxes, outside the taxable income. */
  readonly capitalFlatTax: Range<Cents>
}

/**
 * § 2 EStG from the Summe der Einkünfte to the festzusetzende Einkommensteuer, and the Soli on it (§ 3 SolZG).
 * Every amount that depends on the Vorsorge deduction is a range: `from` belongs to the larger deduction.
 */
export function assessIncome(input: AssessmentInput) {
  const { year } = input
  const joint = input.filing === 'zusammen'
  const sumOfIncomeEur = asCents(input.people.reduce((sum, person) => sum + person.incomeEur + businessTotal(person.business), 0) + input.rentalSurplusEur)
  // The relief comes off a positive Summe der Einkünfte only, so it never enlarges a loss for § 10d.
  const gdeBeforeLossesEur = asCents(sumOfIncomeEur - Math.min(input.singleParentReliefEur, Math.max(0, sumOfIncomeEur)))
  const losses = lossesInCents(year, joint, gdeBeforeLossesEur, input.losses)
  const deductibleBurdenEur = extraordinaryBurdenDeduction({
    year,
    gdeCents: asCents(Math.max(0, gdeBeforeLossesEur)),
    expensesCents: input.healthExpensesCent,
    filing: input.filing,
    childrenBracket: input.childrenBracket,
  })
  // § 10b Abs. 1 EStG: compare the two limits before adding unrelated deductions (§ 10c).
  const donationLimit = Math.max(
    floorRateCents(asCents(Math.max(0, gdeBeforeLossesEur)), DONATION_LIMITS.incomeShare),
    floorRateCents(asCents(Math.max(0, input.turnoverAndPayrollEur ?? 0)), DONATION_LIMITS.businessShare),
  )
  const deductibleDonations = Math.min(input.donationsEur, donationLimit)
  const specialExpenses = asCents(Math.max(input.specialExpensesLumpSum, input.specialExpensesEur + deductibleDonations))
  const incomeAfter = (provision: number) => asCents(Math.max(0, losses.gdeAfterLossesEur - provision - specialExpenses - deductibleBurdenEur))
  /** Before any child allowance. */
  const zve = { from: incomeAfter(input.provision.to), to: incomeAfter(input.provision.from) }

  // § 34 and § 34a take their parts out of the tariff (ADR-0101 §22), § 32b sets its rate.
  const compute = withSpecialTariffsCents((z: number) => (joint ? splittingTariff(z, 0, year) : basicTariff(z, year)), input.special, asCents(input.progressionEur))
  const tariff = (amount: number) => compute(asCents(amount))
  // Günstigerprüfung (§ 31 Satz 4 EStG): an allowance is deducted only when it saves more tax than the Kindergeld of
  // that child, child by child from the oldest, each on the income the allowances before it left.
  const allowanceEur = input.childClaims.reduce((sum, claim) => sum + claim.allowanceEur, 0)
  let usedAllowanceEur = 0
  let usedBenefitEur = 0
  for (const claim of input.childClaims) {
    const saving = tariff(asCents(Math.max(0, zve.to - usedAllowanceEur))) - tariff(Math.max(0, zve.to - usedAllowanceEur - claim.allowanceEur))
    if (claim.allowanceEur > 0 && saving > claim.childBenefitEur) {
      usedAllowanceEur += claim.allowanceEur
      usedBenefitEur += claim.childBenefitEur
    }
  }
  const tariffAt = (z: number) => tariff(Math.max(0, z - usedAllowanceEur))
  const afterAllAllowances = (z: number) => tariff(Math.max(0, z - allowanceEur))

  // § 35 EStG per person (BMF 3.11.2016 Rn. 10, 16), off the tariff tax before § 35a (Rn. 4).
  const persons = input.people.map((person, index) => creditPersonCents(person.business, index === 0 ? [asCents(person.incomeEur), asCents(input.rentalSurplusEur)] : [asCents(person.incomeEur)]))
  const afterCredit = (tax: Cents) => creditedCents(persons, tax)
  const applyHouseholdTaxReduction = (tax: Cents, reduction: number) => asCents(Math.max(0, tax - roundHalfUp(asCents(reduction), WHOLE_EURO)))
  const credited = { from: afterCredit(tariffAt(zve.from)), to: afterCredit(tariffAt(zve.to)) }
  const reducedTax = {
    from: applyHouseholdTaxReduction(credited.from.taxEur, input.householdReductionEur),
    to: applyHouseholdTaxReduction(credited.to.taxEur, input.householdReductionEur),
  }
  // The Kindergeld is added back where the allowance was deducted (§ 31 Satz 4 EStG); the flat tax comes on top.
  const incomeTax = { from: sumCents(reducedTax.from, usedBenefitEur, input.capitalFlatTax.from), to: sumCents(reducedTax.to, usedBenefitEur, input.capitalFlatTax.to) }

  // The Soli is measured on the tax after all child allowances (§ 3 Abs. 2 SolZG), after § 35 and § 35a, to the
  // cent; the Soli on the flat tax knows no exemption limit (§ 3 Abs. 3 Satz 2 SolZG).
  const limits = soliExemptionLimits(year)
  const exemptionLimit = joint ? limits.joint : limits.single
  const soliAt = (z: number, flatTax: number) =>
    asCents(solidaritaetszuschlagInCents(tariffEuros(applyHouseholdTaxReduction(afterCredit(afterAllAllowances(z)).taxEur, input.householdReductionEur)), exemptionLimit) + soliOnFlatTax(tariffEuros(flatTax)))
  const soli = { from: soliAt(zve.from, input.capitalFlatTax.from), to: soliAt(zve.to, input.capitalFlatTax.to) }

  return {
    sumOfIncomeEur,
    gdeBeforeLossesEur,
    specialExpenses,
    losses,
    deductibleBurdenEur,
    zve,
    /** As on the notice: after the child allowances when they win over the Kindergeld (§ 2 Abs. 5 EStG). */
    taxableIncome: { from: asCents(Math.max(0, zve.from - usedAllowanceEur)), to: asCents(Math.max(0, zve.to - usedAllowanceEur)) },
    allowanceEur: asCents(allowanceEur),
    usedAllowanceEur: asCents(usedAllowanceEur),
    usedBenefitEur: asCents(usedBenefitEur),
    /** The tariff tax on the taxable income, before § 35 and § 35a. */
    tariffTax: { from: tariffAt(zve.from), to: tariffAt(zve.to) },
    /** The tariff tax after § 35, with the credit itself. */
    credited,
    /** After § 35 and § 35a. */
    reducedTax,
    incomeTax,
    soli,
    persons,
    /** § 51a Abs. 2 EStG: the basis of the church tax of a couple, after all child allowances and § 35a, without § 35 (Satz 3). */
    churchBasisAt: (z: number) => applyHouseholdTaxReduction(afterAllAllowances(z), input.householdReductionEur),
  }
}
