export interface PartnerCouplingRecord {
  id: string
  personAUserId: string
  personBUserId: string
  taxYear: number
  filingType: 'einzel' | 'zusammen'
  /** SHA-256 of the code (`hashInvitationCode`); the code itself is never stored. */
  invitationCodeHash: string | null
  invitationCodeValidUntil: Date | null
  /** When Person B (own account) agreed to share this year with A (decision 3, API-3); null while not. */
  personBConsentedAt?: Date | null
  /**
   * Set only on a row handed out by `couplingVisibleTo`: the year is joint, Person B has an own account and has
   * not agreed to it yet, so `personBUserId` is left empty for Person A. Never stored.
   */
  personBWithheld?: true
}

export const PARTNER_COUPLING_REPOSITORY = Symbol('PARTNER_COUPLING_REPOSITORY')

export interface PartnerCouplingRepository {
  findByUserAndYear(userId: string, taxYear: number): Promise<PartnerCouplingRecord | null>
  /** Every row of this year in which the account is Person A or Person B (an account should be in one at most). */
  listForUserAndYear(userId: string, taxYear: number): Promise<PartnerCouplingRecord[]>
  findByInvitationCodeHash(codeHash: string): Promise<PartnerCouplingRecord | null>
  /**
   * Puts a new invitation (or none) on Person A's joint-return row, only while Person B is still the one the caller
   * read: a conditional write, so a redeemer who joined in between is neither replaced by the placeholder nor given
   * back a code. False when the row no longer matches.
   */
  replaceInvitation(
    personAUserId: string,
    taxYear: number,
    expectedPersonBUserId: string,
    data: { invitationCodeHash: string | null; invitationCodeValidUntil: Date | null },
  ): Promise<boolean>
  /** Every year in which this account is person A — the household migration reads it (ADR-0062). */
  listForPersonA(personAUserId: string): Promise<PartnerCouplingRecord[]>
  upsert(
    personAUserId: string,
    taxYear: number,
    data: {
      personBUserId: string
      filingType: 'einzel' | 'zusammen'
      invitationCodeHash?: string | null
      invitationCodeValidUntil?: Date | null
      personBConsentedAt?: Date | null
    },
  ): Promise<PartnerCouplingRecord>
  /**
   * Redeems an invitation code for Person B, atomically (API-8): of two accounts redeeming the same code at once,
   * exactly one gets the row; the other gets null. The redemption is B's consent for that year.
   */
  claimInvitation(codeHash: string, taxYear: number, personBUserId: string, now: Date): Promise<PartnerCouplingRecord | null>
  /** Person B agrees to share this year with A (decision 3). */
  recordPersonBConsent(id: string, personBUserId: string, now: Date): Promise<PartnerCouplingRecord | null>
  /** Person B takes the consent for this year back (decision 3); A sees nothing of B for it from then on. */
  withdrawPersonBConsent(id: string, personBUserId: string): Promise<PartnerCouplingRecord | null>
  delete(personAUserId: string, taxYear: number): Promise<boolean>
}
