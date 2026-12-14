// One calculation from the Einkünfte to the income tax and the Solidaritätszuschlag, for a single person and
// for a couple assessed together. Until 2026-12-02 tax-estimate.ts and married-estimate.ts each carried this
// chain; they differed only where the statute does, and that is what the caller passes in here: the filing
// (tariff, exemption limit, loss limits, § 33 brackets), the persons, the relief of a single parent and the
// children whose allowance is compared with the Kindergeld. What a profile is made of (wage, pension, Swiss
// wage), the church tax and the credits stay with the two estimates.
import { roundToCents, euroFromCents, type Cents } from '../common/cents'
import { DONATION_LIMITS } from '../math/tax-parameters'
import type { Range } from '../common/range'
import { withSpecialTariffs, type SpecialTariffFacts } from '../domains/business/special-tariffs'
import type { BurdenChildrenBracket } from '../domains/extraordinary-burdens'
import { applyHouseholdTaxReduction } from '../domains/household-services'
import { incomeTax as basicTariff, soliExemptionLimits, soliOnFlatTax, solidaritaetszuschlagInCents, splittingTariff, type IncomeTaxYear } from '../math/tarif'
import { afterTradeTaxCredit, businessTotal, creditPerson, lossesOfYear, type BusinessIncome, type LossCarry } from './business-income'
import type { EstimateChurchTax } from '../domains/church-tax'
import type { flatTaxOnCapital } from './capital-flat-tax'
import { churchTaxBalance, withCapitalChurchTax, extraordinaryBurdenDeduction } from './estimate-parts'

/** One child's side of the comparison of § 31 Satz 4 EStG. */
export interface ChildAllowanceClaim {
  /** The allowances of § 32 Abs. 6 EStG for the months the child counts. */
  readonly allowanceEur: number
  /** The Kindergeld claim for the same months. */
  readonly childBenefitEur: number
}

export interface AssessmentInput {
  readonly year: IncomeTaxYear
  /** `zusammen`: § 26b EStG, splitting tariff and doubled limits. */
  readonly filing: 'einzel' | 'zusammen'
  /** The persons, A first: the Einkünfte from wage or pension after Werbungskosten, and the Gewinneinkünfte. */
  readonly people: readonly { readonly incomeEur: number; readonly business: BusinessIncome | undefined }[]
  /** § 21 EStG; not split between spouses, it counts as the first person's (a known limit for § 35 and the church tax shares). */
  readonly rentalSurplusEur: number
  /** § 24b EStG; 0 for a couple and for a person who is not a single parent. */
  readonly singleParentReliefEur: number
  readonly losses: LossCarry | undefined
  readonly healthExpensesEur: number | undefined
  readonly childrenBracket: BurdenChildrenBracket
  /** The Vorsorge deduction; a range while the lines of the certificate are not known (ADR-0094). */
  readonly provision: Range
  readonly specialExpensesEur: number
  readonly donationsEur: number
  readonly specialExpensesLumpSum: number
  readonly turnoverAndPayrollEur?: number | undefined
  /** § 34 and § 34a EStG of all persons together. */
  readonly special: SpecialTariffFacts | undefined
  /** § 32b EStG: the tax-free income that sets the rate; 0 = the plain tariff. */
  readonly progressionEur: number
  /** The children whose allowance is compared with the Kindergeld, the oldest first; none where the estimate makes no comparison. */
  readonly childClaims: readonly ChildAllowanceClaim[]
  /** § 35a EStG. */
  readonly householdReductionEur: number
  /** § 32d Abs. 1 EStG: the flat tax on capital income the return taxes, outside the taxable income. */
  readonly capitalFlatTax: Range
}

/**
 * § 2 EStG from the Summe der Einkünfte to the festzusetzende Einkommensteuer, and the Soli on it (§ 3 SolZG).
 * Every amount that depends on the Vorsorge deduction is a range: `from` belongs to the larger deduction.
 */
export function assessIncome(input: AssessmentInput) {
  const { year } = input
  const joint = input.filing === 'zusammen'
  const sumOfIncomeEur = input.people.reduce((sum, person) => sum + person.incomeEur + businessTotal(person.business), 0) + input.rentalSurplusEur
  // The relief comes off a positive Summe der Einkünfte only, so it never enlarges a loss for § 10d.
  const gdeBeforeLossesEur = sumOfIncomeEur - Math.min(input.singleParentReliefEur, Math.max(0, sumOfIncomeEur))
  const losses = lossesOfYear(year, joint, gdeBeforeLossesEur, input.losses)
  const deductibleBurdenEur = extraordinaryBurdenDeduction({
    year,
    gdeEur: Math.max(0, gdeBeforeLossesEur),
    expensesEur: input.healthExpensesEur,
    filing: input.filing,
    childrenBracket: input.childrenBracket,
  })
  // § 10b Abs. 1 EStG: compare the two limits before adding unrelated deductions (§ 10c).
  const donationLimit = Math.max(0, gdeBeforeLossesEur * DONATION_LIMITS.incomeShare, (input.turnoverAndPayrollEur ?? 0) * DONATION_LIMITS.businessShare)
  const deductibleDonations = Math.min(input.donationsEur, donationLimit)
  const specialExpenses = Math.max(input.specialExpensesLumpSum, input.specialExpensesEur + deductibleDonations)
  const incomeAfter = (provision: number) => Math.max(0, losses.gdeAfterLossesEur - provision - specialExpenses - deductibleBurdenEur)
  /** Before any child allowance. */
  const zve = { from: incomeAfter(input.provision.to), to: incomeAfter(input.provision.from) }

  // § 34 and § 34a take their parts out of the tariff (ADR-0101 §22), § 32b sets its rate.
  const tariff = withSpecialTariffs((z: number) => (joint ? splittingTariff(z, 0, year) : basicTariff(z, year)), input.special, input.progressionEur)
  // Günstigerprüfung (§ 31 Satz 4 EStG): an allowance is deducted only when it saves more tax than the Kindergeld of
  // that child, child by child from the oldest, each on the income the allowances before it left.
  const allowanceEur = input.childClaims.reduce((sum, claim) => sum + claim.allowanceEur, 0)
  let usedAllowanceEur = 0
  let usedBenefitEur = 0
  for (const claim of input.childClaims) {
    const saving = tariff(Math.max(0, zve.to - usedAllowanceEur)) - tariff(Math.max(0, zve.to - usedAllowanceEur - claim.allowanceEur))
    if (claim.allowanceEur > 0 && saving > claim.childBenefitEur) {
      usedAllowanceEur += claim.allowanceEur
      usedBenefitEur += claim.childBenefitEur
    }
  }
  const tariffAt = (z: number) => tariff(Math.max(0, z - usedAllowanceEur))
  const afterAllAllowances = (z: number) => tariff(Math.max(0, z - allowanceEur))

  // § 35 EStG per person (BMF 3.11.2016 Rn. 10, 16), off the tariff tax before § 35a (Rn. 4).
  const persons = input.people.map((person, index) => creditPerson(person.business, index === 0 ? [person.incomeEur, input.rentalSurplusEur] : [person.incomeEur]))
  const afterCredit = (tax: number) => afterTradeTaxCredit(persons, tax)
  const credited = { from: afterCredit(tariffAt(zve.from)), to: afterCredit(tariffAt(zve.to)) }
  const reducedTax = {
    from: applyHouseholdTaxReduction(credited.from.taxEur, input.householdReductionEur),
    to: applyHouseholdTaxReduction(credited.to.taxEur, input.householdReductionEur),
  }
  // The Kindergeld is added back where the allowance was deducted (§ 31 Satz 4 EStG); the flat tax comes on top.
  const incomeTax = { from: reducedTax.from + usedBenefitEur + input.capitalFlatTax.from, to: reducedTax.to + usedBenefitEur + input.capitalFlatTax.to }

  // The Soli is measured on the tax after all child allowances (§ 3 Abs. 2 SolZG), after § 35 and § 35a, to the
  // cent; the Soli on the flat tax knows no exemption limit (§ 3 Abs. 3 Satz 2 SolZG).
  const limits = soliExemptionLimits(year)
  const exemptionLimit = joint ? limits.joint : limits.single
  const soliAt = (z: number, flatTax: number) =>
    euroFromCents((solidaritaetszuschlagInCents(applyHouseholdTaxReduction(afterCredit(afterAllAllowances(z)).taxEur, input.householdReductionEur), exemptionLimit) + soliOnFlatTax(flatTax)) as Cents)
  const soli = { from: soliAt(zve.from, input.capitalFlatTax.from), to: soliAt(zve.to, input.capitalFlatTax.to) }

  return {
    sumOfIncomeEur,
    gdeBeforeLossesEur,
    specialExpenses,
    losses,
    deductibleBurdenEur,
    zve,
    /** As on the notice: after the child allowances when they win over the Kindergeld (§ 2 Abs. 5 EStG). */
    taxableIncome: { from: Math.max(0, zve.from - usedAllowanceEur), to: Math.max(0, zve.to - usedAllowanceEur) },
    allowanceEur,
    usedAllowanceEur,
    usedBenefitEur,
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

type Assessment = ReturnType<typeof assessIncome>
type CapitalTax = ReturnType<typeof flatTaxOnCapital>

export type IncomeFacts = Omit<AssessmentInput, 'provision' | 'capitalFlatTax'>

interface EstimatePlan<T extends EstimateChurchTax | undefined> {
  readonly income: IncomeFacts
  readonly provision: Range
  readonly capitalTax: () => CapitalTax
  readonly churchOnIncome: (assessment: Assessment) => T
  readonly bankChurchTax: number | undefined
  /** Includes wage and capital credits, withheld Soli and both advance payments. */
  readonly paidLessIncomeTax: (tax: number) => number
}

/** Preserve the inverse endpoints: a high liability gives the low end of the refund. */
function reconcile(assessment: Assessment, paidLessTax: (tax: number) => number, church: Range): Range {
  const { incomeTax, soli } = assessment
  return {
    from: roundToCents(paidLessTax(incomeTax.to) - soli.to + church.from),
    to: roundToCents(paidLessTax(incomeTax.from) - soli.from + church.to),
  }
}

/** § 36 EStG. A single return supplies one person. Both filing types use the same liability and settlement stages. */
export function estimateCase<T extends EstimateChurchTax | undefined>(plan: EstimatePlan<T>) {
  const { income, provision } = plan
  const capital = plan.capitalTax()
  const assessment = assessIncome({ ...income, provision, capitalFlatTax: capital.incomeTax })
  const churchTax = withCapitalChurchTax(plan.churchOnIncome(assessment), capital.churchTax, plan.bankChurchTax)
  const result = reconcile(assessment, plan.paidLessIncomeTax, churchTaxBalance(churchTax))
  return { assessment, capital, settlement: { churchTax, result } }
}
