import { displayDraft } from '../../common/draft-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { addAmounts, majorText, provenanceKey, type AdvisorActionProposal, type AdvisorCountedItem } from '@steuereule/core'
import { ConfirmationService } from '../../confirmation/confirmation.service.js'
import type { CountTarget, ReceiptDraftRecord } from '../../receipt/document-staging.port.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import { ACCUMULATING_KEYS, type ExistingAmount } from './document-amounts.js'

/**
 * The read side of document drafts: which drafts came from a Beleg, what receipts already counted into a
 * field, and what a document's amount meets there. Writes nothing.
 */
@Injectable()
export class DocumentDraftLookup {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(ConfirmationService) private readonly confirmationService: ConfirmationService,
  ) {}

  /** The drafts from the requested year (default all years) that came from a Beleg, metadata only (ADR-0097): for its processing state. */
  async receiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]> {
    return this.advisorRepo.listReceiptDrafts(userId, messageIds, taxYear)
  }

  /**
   * What receipts already counted into a field that adds up (donations, a health insurer's premiums):
   * in applied drafts and in the draft still waiting (ADR-0080).
   */
  async countedReceiptItems(userId: string, taxYear: number, target: CountTarget): Promise<AdvisorCountedItem[]> {
    const drafts = await this.draftsFor(userId, taxYear, target)
    const items = drafts.filter(d => d.status === 'applied').flatMap(d => d.countedItems ?? [])
    const pending = drafts.filter(d => d.status === 'pending' && d.combination !== 'replace').at(-1)
    if (!pending?.countedItems) return items
    const id = target.retryReceiptId
    const key = provenanceKey(target.screen, target.field, target.instance ?? undefined)
    if (id && target.person !== 'B' && ACCUMULATING_KEYS.has(key) && pending.expectedPreviousValue !== undefined &&
        pending.countedItems.some(item => item.receiptId === id && item.contributionCents !== undefined)) {
      const current = await this.confirmationService.valueWithSource(userId, taxYear, key)
      if (current.value !== pending.expectedPreviousValue) {
        // Only this upload is being read again. Keep both applied receipts
        // and every other pending item in the duplicate check.
        return [...items, ...pending.countedItems.filter(item => item.receiptId !== id)]
      }
    }
    return [...items, ...pending.countedItems]
  }

  /**
   * What a document's amount meets in its field (ADR-0092 §6): the draft still waiting for it, or else
   * the value recorded, and whether that came from this very document, another one, or by hand / the chat.
   */
  async existingAmount(userId: string, taxYear: number, dataUserId: string, target: CountTarget, receiptId: string | null): Promise<ExistingAmount> {
    const drafts = await this.draftsFor(userId, taxYear, target)
    // The receipts already in this field (applied or waiting): another one of them again is a copy or a correction.
    const marks = drafts.filter((a) => a.status === 'applied' || (a.status === 'pending' && (receiptId === null || a.receiptId !== receiptId))).flatMap((a) => (a.receiptMark ? [a.receiptMark] : []))
    const pending = drafts.filter((a) => a.status === 'pending' && a.combination !== 'replace').at(-1)
    const key = provenanceKey(target.screen, target.field, target.instance ?? undefined)
    const stored = await this.confirmationService.valueWithSource(dataUserId, taxYear, key).catch(() => ({ value: null, receiptId: null }))
    if (pending !== undefined && (pending.expectedPreviousValue === stored.value || pending.expectedPreviousValue === undefined)) {
      const own = receiptId !== null && pending.receiptId === receiptId
      return { value: pending.newValue, source: own ? 'thisDocument' : 'other', fromDocument: pending.receiptId !== undefined, counted: pending.countedItems ?? [], marks, companions: pending.companionFields ?? {} }
    }
    // A user edited the field after staging. Rebuild only from unconfirmed
    // contributions. Previously applied bills belong to the old baseline.
    if (pending && ACCUMULATING_KEYS.has(key) && pending.countedItems?.length) {
      const confirmed = new Set(drafts.filter(d => d.status === 'applied').flatMap(d => d.countedItems?.map(item => item.receiptId) ?? []))
      const counted = pending.countedItems.filter(item => item.receiptId && item.receiptId !== receiptId && !confirmed.has(item.receiptId))
      if (counted.length && counted.every(item => item.contributionCents !== undefined)) {
        const value = addAmounts(stored.value ?? '0', majorText(counted.reduce((sum, item) => sum + item.contributionCents!, 0)))
        const companions: Record<string, string> = {}
        const invoice = 'haushalt-handwerker-rechnungsbetrag'
        if (counted.some(item => item.invoiceCents !== undefined)) {
          const base = await this.confirmationService.readRawValue(dataUserId, taxYear, target.screen + '.' + invoice)
          companions[invoice] = addAmounts(base ?? '0', majorText(counted.reduce((sum, item) => sum + (item.invoiceCents ?? 0), 0)))
        }
        return { value, source: 'other', fromDocument: true, counted, marks, companions }
      }
    }
    if (stored.value === null) return { value: null, source: 'none', fromDocument: false, counted: [], marks }
    const own = receiptId !== null && stored.receiptId === receiptId
    // What the applied draft counted (a statement, its period): a later document is compared with it.
    // A later manual edit can leave an older receipt in the history. Its contribution must
    // never be subtracted from the edited amount when the old document is taken back.
    const applied = drafts.filter(a => a.status === 'applied').at(-1)
    const counted = applied?.newValue === stored.value && (applied.receiptId ?? null) === stored.receiptId
      ? applied.countedItems ?? [] : []
    return { value: stored.value, source: own ? 'thisDocument' : 'other', fromDocument: stored.receiptId !== null || counted.length > 0, counted, marks }
  }

  private async draftsFor(userId: string, taxYear: number, target: CountTarget): Promise<AdvisorActionProposal[]> {
    return (await this.advisorRepo.listForUserAndYear(userId, taxYear))
      .flatMap((m) => [...(m.meta?.action ? [m.meta.action] : []), ...(m.meta?.actions ?? [])])
      .filter(
        (a) =>
          a.screen === target.screen &&
          a.field === target.field &&
          (a.person ?? 'A') === (target.person ?? 'A') &&
          (a.instance ?? null) === (target.instance ?? null),
      ).map(displayDraft)
  }

}
