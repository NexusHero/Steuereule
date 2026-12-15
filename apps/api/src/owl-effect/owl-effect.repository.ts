import type { Cents } from '@steuereule/core'

/** What a confirmed owl draft was worth when the user confirmed it (ADR-0120). */
export interface OwlEffectRecord {
  readonly userId: string
  readonly taxYear: number
  /** The draft (its action id) the effect belongs to. */
  readonly actionId: string
  /** The provenance key of the field the draft wrote. */
  readonly fieldKey: string
  /** The change of the refund in cents by the app's own estimate, at its lower and at its upper end; positive = more refund. */
  readonly effectFromCent: Cents
  readonly effectToCent: Cents
  /** The day of the confirmation, `YYYY-MM-DD`. */
  readonly confirmedOn: string
}

export const OWL_EFFECT_REPOSITORY = Symbol('OWL_EFFECT_REPOSITORY')

/** The persistence seam of the owl's recorded effect: append and read, nothing else. */
export interface OwlEffectRepository {
  /** Appends the rows; joins the transaction of the confirmation it is called in. */
  append(records: readonly OwlEffectRecord[]): Promise<void>
  /** Removes the row of one draft, when its confirmation is undone; only the user's own row. */
  removeForAction(userId: string, actionId: string): Promise<void>
  /** Every row of the user, oldest first. */
  listForUser(userId: string): Promise<readonly OwlEffectRecord[]>
}
