// Source of the calculation bundle inside prototype.html. Sample data only.
import { taxEstimateEmployee } from '../../../../packages/core/src/engine/tax-estimate'
import { estimateMarriedCouple } from '../../../../packages/core/src/engine/married-estimate'
import { rentalSurplusEur } from '../../../../packages/core/src/domains/rental'
import { childcareDeductionEur } from '../../../../packages/core/src/domains/childcare'
import { commuterAllowance } from '../../../../packages/core/src/common/workdays'
import { calculateHouseholdServicesReduction } from '../../../../packages/core/src/domains/household-services'
import { childTaxAllowance, monthlyChildBenefitClaim } from '../../../../packages/core/src/domains/children'
const year = 2025
const way = (km: number, days: number) => commuterAllowance({ oneWayKm: km, days, year, withCar: true } as never)
const craft = (eur: number) => calculateHouseholdServicesReduction({ year, craftsmenEur: eur }).craftsmenReductionEur
export function single(v: any) {
  const w = way(v.km, v.tage)
  const e: any = taxEstimateEmployee({ year, bruttoarbeitslohn: 52000, lohnsteuer: 7590, soliWithheldEur: 0, sozialversicherung: 11180, commuterAllowance: w, otherIncomeRelatedExpenses: v.geraet, donations: v.spende, selfPaidKvPv: 0 })
  return { from: e.result.from, to: e.result.to, wege: [w + v.geraet] }
}
export function family(v: any) {
  const wa = way(v.km, v.tage), wb = way(v.km2, v.tage2)
  const rent: any = v.wohnung ? rentalSurplusEur({ taxYear: year, rentEur: v.miete * 12, apportionedCostsEur: 0, workExpensesEur: v.kosten, debtInterestEur: v.zinsen, buildingCostEur: 140000, completionYear: 1992, acquisitionDate: '2019-04-01' } as never) : { surplusEur: 0, depreciationEur: 0 }
  const spouse = (g: number, t: number, s: number, c: number) => ({ kind: 'employee' as const, grossWage: g, wageTax: t, socialSecurity: s, commuteAllowance: c, selfPaidHealthCare: 0, soliWithheldEur: 0 })
  const benefit = monthlyChildBenefitClaim(year) * 12
  const e: any = estimateMarriedCouple({ year, a: spouse(52000, 7590, 11180, wa), b: spouse(24000, 1060, 5160, wb), children: v.kinder, childBenefit: benefit * v.kinder,
    childAllowances: Array.from({ length: v.kinder }, () => ({ allowanceEur: childTaxAllowance(year), childBenefitEur: benefit })),
    rentalSurplus: rent.surplusEur, donations: v.spende, childcareDeductionEur: childcareDeductionEur(year, v.kita, '2021-05-10'), householdReductionEur: craft(v.handwerk) } as never)
  return { from: e.result.from, to: e.result.to, wege: [wa, wb], ueberschuss: rent.surplusEur, afa: rent.depreciationEur, freibetrag: e.childAllowanceUsed }
}
