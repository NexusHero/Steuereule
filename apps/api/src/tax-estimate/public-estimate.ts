import type { TaxEstimateDto } from './dto/tax-estimate.dto.js'
import type { TaxEstimateStatus } from './tax-estimate.service.js'

type Business = NonNullable<Extract<TaxEstimateStatus, { kind: 'spanne' }>['business']>

function publicBusiness({ tradeTaxCreditBasis, ...amounts }: Business) {
  return { ...amounts, ...(tradeTaxCreditBasis && { tradeTaxCreditBasis }) }
}

/** Only declared items leave the service. In particular, do not spread the internal breakdown into HTTP. */
export function publicEstimate(status: TaxEstimateStatus) {
  if (status.kind === 'offen') return { kind: status.kind, missing: [...status.missing] }
  if (status.kind !== 'spanne') return status
  const business = status.business && publicBusiness(status.business)
  return {
    kind: status.kind,
    werbungskosten: status.werbungskosten,
    provision: status.provision,
    specialExpenses: status.specialExpenses,
    taxableIncome: status.taxableIncome,
    incomeTax: status.incomeTax,
    solidaritaetszuschlag: status.solidaritaetszuschlag,
    anrechnung: status.anrechnung,
    result: status.result,
    churchTaxOpen: status.churchTaxOpen,
    ...(status.churchTax && { churchTax: status.churchTax }),
    ...(business && { business }),
    ...(status.prepayments !== undefined && { prepayments: status.prepayments }),
    ...(status.laterAmounts !== undefined && { laterAmounts: status.laterAmounts }),
    ...(status.jointAssessment !== undefined && { jointAssessment: status.jointAssessment }),
  } satisfies TaxEstimateDto
}
