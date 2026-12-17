import type { Cents } from '@steuereule/core'

/** What Anlage Kind needs beyond the child's identity. */
export interface ChildDetails {
  kinship: string | null
  kinshipB: string | null
  familyBenefitsOffice: string | null
  domesticResidenceAllYear: boolean | null
  otherParent: string | null
  otherParentName: string | null
  otherParentBirthDate: string | null
  otherParentAddress: string | null
  otherParentKind: string | null
  otherParentDiedOn: string | null
  registeredWithMeAllYear: boolean | null
  childBenefitToMeAllYear: boolean | null
  healthBasicEur: Cents | null
  careEur: Cents | null
  swissFamilyAllowanceEur: Cents | null
  /** Anlage Kind Zeile 67 (Kz 51): childcare paid, provider, period (ADR-0076); null = not entered. */
  childcareEur?: Cents | null
  childcareProvider?: string | null
  childcareFrom?: string | null
  childcareTo?: string | null
  /** Who receives the Swiss Kinderzulage with their wage (ADR-0088). */
  swissFamilyAllowancePayer?: 'A' | 'B' | null
  /** The child's KV/PV is with a foreign insurer: Anlage Kind Kz 89 instead of Kz 66/67 (ADR-0090). */
  healthInsuranceAbroad?: boolean | null
}

export interface ChildRecord extends ChildDetails {
  id: string
  userId: string
  taxYear: number
  sequenceNumber: number
  firstName: string
  lastName: string
  geburtsdatum: string
  taxId: string | null
  childBenefitClaimEur: Cents | null
}

export type CreateChildData = {
  firstName: string
  lastName: string
  geburtsdatum: string
  taxId?: string | null
  childBenefitClaimEur?: Cents | null
} & Partial<ChildDetails>

export const CHILD_REPOSITORY = Symbol('CHILD_REPOSITORY')

/** What Anlage Kind needs beyond the child's identity. */
export interface ChildRepository {
  listForUserAndYear(userId: string, taxYear: number): Promise<ChildRecord[]>
  /** Every year of the account, oldest first — the household migration reads it (ADR-0062). */
  listAllForUser(userId: string): Promise<ChildRecord[]>
  create(userId: string, taxYear: number, data: CreateChildData): Promise<ChildRecord>
  /** With a cap: null, and nothing created, when the year already holds `maxRows` children; count and insert are one step. */
  create(userId: string, taxYear: number, data: CreateChildData, maxRows: number): Promise<ChildRecord | null>
  update(
    userId: string,
    taxYear: number,
    id: string,
    data: {
      firstName?: string
      lastName?: string
      geburtsdatum?: string
      taxId?: string | null
      childBenefitClaimEur?: Cents | null
    } & Partial<ChildDetails>,
  ): Promise<ChildRecord | null>
  delete(userId: string, taxYear: number, id: string): Promise<boolean>
}
