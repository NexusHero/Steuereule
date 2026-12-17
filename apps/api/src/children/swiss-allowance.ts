import { convertRappen, WHOLE_EURO, swissAllowanceCentsPerChild, type Cents } from '@steuereule/core'
import type { CrossBorderSalaryStatementRecord } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import type { ChildRecord } from './child.repository.js'

/** A parent's Swiss family allowances of the year in EUR (Anlage N-Gre Z. 8 at the Lohnausweis rate). */
export function allowanceTotalCents(record: CrossBorderSalaryStatementRecord | null | undefined): Cents | null {
  const rappen = record?.nGre.familienzulagenChf
  const rate = record?.exchangeRateValue ?? null
  return rappen != null && rappen > 0 && rate !== null && rate > 0 ? convertRappen(rappen, rate, WHOLE_EURO) : null
}

/** Each child's Swiss Kinderzulage in EUR: its own amount, or its share of the paying parent's (ADR-0088). */
export function childAllowanceCents(
  children: readonly ChildRecord[],
  a: CrossBorderSalaryStatementRecord | null | undefined,
  b: CrossBorderSalaryStatementRecord | null | undefined,
): (Cents | null)[] {
  return swissAllowanceCentsPerChild(
    children.map((k) => ({ payer: k.swissFamilyAllowancePayer ?? null, ownEur: k.swissFamilyAllowanceEur })),
    { A: allowanceTotalCents(a), B: allowanceTotalCents(b) },
  )
}
