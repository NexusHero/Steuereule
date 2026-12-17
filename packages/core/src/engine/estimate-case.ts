import { sumCents } from './estimate-money'
import type { Cents } from '../common/cents'
import type { Range } from '../common/range'
import type { EstimateChurchTax } from '../domains/church-tax'
import { assessIncome, type AssessmentInput } from './assess-income'
import type { flatTaxOnCapital } from './capital-flat-tax'
import { churchTaxBalance, withCapitalChurchTax } from './estimate-parts'

type Assessment = ReturnType<typeof assessIncome>
type CapitalTax = ReturnType<typeof flatTaxOnCapital>

export type IncomeFacts = Omit<AssessmentInput, 'provision' | 'capitalFlatTax'>

interface EstimatePlan<T extends EstimateChurchTax<Cents> | undefined> {
  readonly income: IncomeFacts
  readonly provision: Range<Cents>
  readonly capitalTax: () => CapitalTax
  readonly churchOnIncome: (assessment: Assessment) => T
  readonly bankChurchTax: number | undefined
  /** Includes wage and capital credits, withheld Soli and both advance payments. */
  readonly balanceBeforeSoli: (tax: number) => number
}

/** Preserve the inverse endpoints: a high liability gives the low end of the refund. */
function reconcile(assessment: Assessment, balanceBeforeSoli: (tax: number) => number, church: Range): Range<Cents> {
  const { incomeTax, soli } = assessment
  return {
    from: sumCents(balanceBeforeSoli(incomeTax.to), -soli.to, church.from),
    to: sumCents(balanceBeforeSoli(incomeTax.from), -soli.from, church.to),
  }
}

/** § 36 EStG. A single return supplies one person. Both filing types use the same liability and settlement stages. */
export function estimateCase<T extends EstimateChurchTax<Cents> | undefined>(plan: EstimatePlan<T>) {
  const { income, provision } = plan
  const capital = plan.capitalTax()
  const assessment = assessIncome({ ...income, provision, capitalFlatTax: capital.incomeTax })
  const churchTax = withCapitalChurchTax(plan.churchOnIncome(assessment), capital.churchTax, plan.bankChurchTax)
  const result = reconcile(assessment, plan.balanceBeforeSoli, churchTaxBalance(churchTax))
  return { assessment, capital, settlement: { churchTax, result } }
}
