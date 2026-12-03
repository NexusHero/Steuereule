import type { AdvisorActionProposal } from '@steuereule/core'
import type { OwlEffectRecord } from '../owl-effect/owl-effect.repository.js'

export const CONFIRMED_DRAFT_EFFECTS = Symbol('CONFIRMED_DRAFT_EFFECTS')

/**
 * The owl's effect, recorded when the user confirms drafts (ADR-0120). `preview` runs before the confirming
 * transaction (a preview rolls back its own); `record` runs inside it, so a draft is applied and its effect
 * stored together, or neither.
 */
export interface ConfirmedDraftEffects {
  /** What each draft would change in the refund by the card's own preview; only drafts whose effect is computed. */
  preview(userId: string, taxYear: number, drafts: readonly AdvisorActionProposal[]): Promise<readonly OwlEffectRecord[]>
  record(effects: readonly OwlEffectRecord[]): Promise<void>
  /** The draft was undone: its effect is no longer the user's. Runs inside the undo transaction. */
  forget(userId: string, actionId: string): Promise<void>
}
