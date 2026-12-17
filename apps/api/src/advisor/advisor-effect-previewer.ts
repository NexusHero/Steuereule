import { orderAdvisorWrites } from './advisor-write-order.js'
import { InvalidInputError } from '../common/domain-error.js'
import { Logger } from '@nestjs/common'
import { asCents, previewMidpointCents, euroFromCents, type Cents, type MarkedValue, provenanceKey, type AdvisorPreviewEffect, type AdvisorPreviewTarget } from '@steuereule/core'
import type { ConfirmationService } from '../confirmation/confirmation.service.js'
import { passThroughTransactionRunner, type TransactionRunner } from '../common/transaction-runner.js'
import type { LinkService } from '../link/link.service.js'
import type { PersonalDataConsentService } from '../owl-mode/personal-data-consent.service.js'
import type { TaxEstimateService, TaxEstimateStatus } from '../tax-estimate/tax-estimate.service.js'

/** Thrown on purpose at the end of an effect preview: the transaction must never commit. */
class PreviewRollback extends Error {}

type PreviewTarget = Omit<AdvisorPreviewTarget, 'values'> & {
  readonly values: ReadonlyArray<readonly [field: string, value: NonNullable<MarkedValue>]>
}

type PreviewStates = { readonly before: TaxEstimateStatus; readonly after: TaxEstimateStatus } | null
  | Extract<AdvisorPreviewEffect, { kind: 'conflict' }>

/** Turns the two estimates of a preview into what the draft card says; honest when there is no figure. */
export function effectFromEstimates(states: PreviewStates): AdvisorPreviewEffect {
  if (states === null) return { kind: 'not-computable', hint: 'Die Wirkung lässt sich gerade nicht berechnen.' }
  if ('kind' in states) return states
  const { before, after } = states
  if (before.kind === 'spanne' && after.kind === 'spanne') {
    const previous = previewMidpointCents(before.result)
    const next = previewMidpointCents(after.result)
    return { kind: 'computed', beforeRefundEur: euroFromCents(previous), afterRefundEur: euroFromCents(next), deltaEur: euroFromCents(asCents(next - previous)) }
  }
  if (after.kind === 'spanne') {
    return { kind: 'not-computable', hint: 'Mit dieser Angabe wird die Schätzung erstmals möglich; einen Unterschied zu vorher gibt es deshalb noch nicht.' }
  }
  if (after.kind === 'offen') {
    return { kind: 'not-computable', hint: 'Wirkung erst berechenbar, wenn die Angaben für die Schätzung vollständig sind (z. B. die Lohnsteuerbescheinigung).' }
  }
  if (after.reason === 'nur-angestellte') {
    return { kind: 'not-computable', hint: 'Prüfe im Interview zuerst die Angaben zu deiner Tätigkeit. Mit den bisherigen Angaben kann ich die Wirkung noch nicht schätzen.' }
  }
  return { kind: 'not-computable', hint: 'Für deine Lebenslage gibt es noch keine automatische Schätzung; die Wirkung kann ich deshalb nicht beziffern.' }
}


/** The change of the refund as a range: at the lower ends and at the upper ends of the two estimates, ordered. */
export type AdvisorEffectRange = { readonly kind: 'computed'; readonly from: Cents; readonly to: Cents } | { readonly kind: 'not-computable'; readonly hint: string }

/**
 * What a draft changes in the refund, without the midpoint of the card: the estimates are ranges, so the change is
 * one too (ADR-0098 §3). A draft whose card has no figure has no range either.
 */
export function effectRangeFromEstimates(states: PreviewStates): AdvisorEffectRange {
  if (states !== null && 'before' in states && states.before.kind === 'spanne' && states.after.kind === 'spanne') {
    const atLower = states.after.result.from - states.before.result.from
    const atUpper = states.after.result.to - states.before.result.to
    return { kind: 'computed', from: asCents(Math.min(atLower, atUpper)), to: asCents(Math.max(atLower, atUpper)) }
  }
  // Where the card has no figure it says why; the range says the same.
  const card = effectFromEstimates(states)
  return { kind: 'not-computable', hint: card.kind === 'computed' ? '' : card.hint }
}

/**
 * The effect of a draft on the refund by the app's own estimate: the one preview the draft's card and the
 * recorded effect of a confirmed draft (ADR-0120) both use. It holds no state and depends on neither the digest
 * nor the drafts, so the recorder can use it without a cycle.
 */
export class AdvisorEffectPreviewer {
  private readonly logger = new Logger('AdvisorTurn')

  constructor(
    private readonly confirmationService: ConfirmationService,
    private readonly transactions: TransactionRunner,
    private readonly personalDataConsent: PersonalDataConsentService,
    private readonly link: LinkService,
    private readonly taxEstimate: TaxEstimateService,
  ) {}

  /**
   * What a draft would do to the refund, by the app's own estimate: once for the stored return,
   * once with the draft's fields written — inside a transaction that is always rolled back, so
   * the preview runs through the very write path „Übernehmen“ uses and leaves nothing behind.
   * Only offered where a real transaction exists; in-memory setups keep the approximation.
   */
  previewEffectFor(userId: string, taxYear: number): ((target: PreviewTarget) => Promise<AdvisorPreviewEffect>) | undefined {
    const run = this.previewStatesFor(userId, taxYear)
    if (run === undefined) return undefined
    return async (target) => effectFromEstimates(await run(target))
  }

  /** The same preview, as the range of the change (ADR-0120): what the recorded effect of a confirmed draft is. */
  previewEffectRangeFor(userId: string, taxYear: number): ((target: PreviewTarget) => Promise<AdvisorEffectRange>) | undefined {
    const run = this.previewStatesFor(userId, taxYear)
    if (run === undefined) return undefined
    return async (target) => effectRangeFromEstimates(await run(target))
  }

  async previewTogether(userId: string, taxYear: number, targets: readonly PreviewTarget[]): Promise<AdvisorEffectRange> {
    const run = this.previewStatesFor(userId, taxYear)
    if (!run || targets.length === 0) return effectRangeFromEstimates(null)
    return effectRangeFromEstimates(await run(targets))
  }

  private previewStatesFor(userId: string, taxYear: number): ((target: PreviewTarget | readonly PreviewTarget[]) => Promise<PreviewStates>) | undefined {
    const estimate = this.taxEstimate
    if (this.transactions === passThroughTransactionRunner) return undefined
    return async (input) => {
      const targets: readonly PreviewTarget[] = 'screen' in input ? [input] : input
      if (this.transactions.isActive() || !this.transactions.rollsBack) return null
      if (targets.some((t) => t.screen === 'interview' && t.values.some(([field]) => field === 'riester-betrag' || field === 'dhf-miete'))) return null
      let states: { before: TaxEstimateStatus; after: TaxEstimateStatus } | null = null
      try {
        // Person B's fields are written where B's data lives; the estimate is the couple's, read for the user.
        const personalDataConsent = await this.personalDataConsent.hasConsent(userId)
        await this.transactions.run(async () => {
          const before = await estimate.getState(userId, taxYear)
          const writes = targets.flatMap(target => target.values.map(([field, value]) => ({
            key: provenanceKey(target.screen, field, target.instance ?? undefined), value, target,
          })))
          const users = new Map<PreviewTarget, string>()
          for (const { key, value, target } of orderAdvisorWrites(writes)) {
            const dataUserId = users.get(target) ?? await this.link.dataUser(userId, taxYear, target.person ?? 'A')
            users.set(target, dataUserId)
            await this.confirmationService.writeConfirmedByAdvisor(dataUserId, taxYear, key, value, undefined, undefined, { personalDataConsent })
          }
          states = { before, after: await estimate.getState(userId, taxYear) }
          throw new PreviewRollback()
        })
      } catch (error) {
        if (!(error instanceof PreviewRollback)) {
          if (error instanceof InvalidInputError && targets.some(t => t.screen === 'commute') &&
              (error.code === 'FAHRTAGE_WIDERSPRUCH' || error.code === 'ARBEITSTAGE_WIDERSPRUCH')) {
            return { kind: 'conflict', hint: 'Die Tage passen nicht zu deinem Arbeitskalender. Bitte prüfe unter „Arbeitsweg“ die Zeiträume, Fahrtage, Homeoffice-Tage und Abwesenheiten. Ich habe dafür keinen Entwurf erstellt.' }
          }
          this.logger.warn(`effect preview failed: ${error instanceof Error ? error.name : 'unknown'}`)
          return null
        }
      }
      return states
    }
  }
}
