import { centsFromEuro, submissionEstimateInCents, type BusinessEstimate } from '@steuereule/core'
import type { BusinessEstimateDto, TaxEstimateDto } from './dto/tax-estimate.dto.js'
import type { TaxEstimateStatus } from './tax-estimate.service.js'

function businessInCents(input: BusinessEstimate): BusinessEstimateDto {
  const { losses, tradeTaxCredit, tradeTaxCreditBasis: basis } = input
  return {
    selfEmployedEur: centsFromEuro(input.selfEmployedEur),
    tradeEur: centsFromEuro(input.tradeEur),
    gdeEur: centsFromEuro(input.gdeEur),
    losses: {
      carryBackDeductedEur: centsFromEuro(losses.carryBackDeductedEur),
      carryForwardDeductedEur: centsFromEuro(losses.carryForwardDeductedEur),
      gdeAfterLossesEur: centsFromEuro(losses.gdeAfterLossesEur),
      newLossEur: centsFromEuro(losses.newLossEur),
      remainingCarryForwardEur: centsFromEuro(losses.remainingCarryForwardEur),
    },
    tradeTaxCredit: { from: centsFromEuro(tradeTaxCredit.from), to: centsFromEuro(tradeTaxCredit.to) },
    ...(basis && { tradeTaxCreditBasis: {
      volumeEur: centsFromEuro(basis.volumeEur),
      tradeIncomeEur: centsFromEuro(basis.tradeIncomeEur),
      totalIncomeEur: centsFromEuro(basis.totalIncomeEur),
    } }),
  }
}

/** Only declared items leave the service. In particular, do not spread the internal breakdown into HTTP. */
export function publicEstimate(status: TaxEstimateStatus) {
  if (status.kind === 'offen') return { kind: status.kind, missing: [...status.missing] }
  if (status.kind !== 'spanne') return status
  const { breakdown: _breakdown, ...summary } = status
  const amounts = submissionEstimateInCents(summary)
  return {
    kind: status.kind,
    werbungskosten: centsFromEuro(status.werbungskosten),
    provision: amounts.provision,
    specialExpenses: amounts.specialExpenses,
    taxableIncome: amounts.taxableIncome,
    incomeTax: amounts.incomeTax,
    solidaritaetszuschlag: amounts.solidaritaetszuschlag,
    anrechnung: amounts.anrechnung,
    result: amounts.result,
    churchTaxOpen: status.churchTaxOpen,
    ...(amounts.churchTax && { churchTax: amounts.churchTax }),
    ...(status.business && { business: businessInCents(status.business) }),
    ...(amounts.prepayments !== undefined && { prepayments: amounts.prepayments }),
    ...(status.laterAmounts !== undefined && { laterAmounts: status.laterAmounts }),
    ...(status.jointAssessment !== undefined && { jointAssessment: status.jointAssessment }),
  } satisfies TaxEstimateDto
}
