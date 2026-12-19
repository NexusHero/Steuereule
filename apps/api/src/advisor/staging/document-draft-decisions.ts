import { type StoredDraft, type StoredMeta, type StoredUndo } from '../../common/draft-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { provenanceKey } from '@steuereule/core'
import { AuditService } from '../../audit/audit.service.js'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../../common/transaction-runner.js'
import { ConfirmationService } from '../../confirmation/confirmation.service.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import { ACCUMULATING_KEYS } from './document-amounts.js'
import { recordReceiptBaseline, remainingReceiptSum } from './receipt-contributions.js'
import { AdvisorDrafts } from '../advisor-drafts.js'

/** What happens to a document's drafts when it moves to another person: taken back, or taken over at once. */
@Injectable()
export class DocumentDraftDecisions {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(ConfirmationService) private readonly confirmationService: ConfirmationService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Inject(AdvisorDrafts) private readonly drafts: AdvisorDrafts,
  ) {}

  /** Takes the given pending drafts as the user's own click would; returns how many were applied. */
  async applyDrafts(userId: string, taxYear: number, actionIds: readonly string[]): Promise<number> {
    return (await this.drafts.applyBatch(userId, taxYear, { drafts: actionIds.map((actionId) => ({ actionId })) })).actions.length
  }

  /**
   * Takes back what one document put into the return (ADR-0092 §4), before it is assigned to someone else:
   * each applied draft from it is undone where the field still holds what the draft wrote — a value
   * changed since by hand or by another source stays — and its drafts still waiting are dismissed.
   * Count a changed field once, even when several applied drafts recorded the same receipt.
   */
  async takeBackDocumentValues(userId: string, taxYear: number, receiptId: string): Promise<number> {
    return this.transactions.run(async () => {
      const takenBack = new Set<string>()
      const baselines = { A: new Map<string, StoredUndo>(), B: new Map<string, StoredUndo>() }
      const undoneAt = new Date().toISOString()
      const history = await this.advisorRepo.listForUserAndYear(userId, taxYear)
      // A later applied sum still owns the same companion (e.g. spenden=Ja).
      // Do not transiently clear it when undoing the earlier snapshot. The
      // surviving sum inherits its pre-receipt baseline via recordReceiptBaseline.
      const shared = { A: new Set<string>(), B: new Set<string>() }
      for (const { meta } of history) {
        for (const draft of [meta?.action, ...meta?.actions ?? []]) {
          if (draft?.status !== 'applied' || !draft.countedItems?.some(item => item.receiptId === receiptId)) continue
          const remaining = remainingReceiptSum(draft, receiptId, new Map())
          for (const entry of remaining?.undoSnapshot ?? []) {
            if (entry.appliedValue === 'Ja') shared[draft.person ?? 'A'].add(entry.key)
          }
        }
      }
      for (const message of history) {
        const meta = message.meta
        if (!meta) continue
        let changed = false
        const takeBack = async (action: StoredDraft): Promise<StoredDraft> => {
          if (action.receiptId !== receiptId && !action.countedItems?.some(item => item.receiptId === receiptId)) return action
          const prior = baselines[action.person ?? 'A']
          const remaining = remainingReceiptSum(action, receiptId, prior)
          if (action.status === 'pending') {
            changed = true
            return remaining ?? { ...action, status: 'dismissed' }
          }
          if (action.status !== 'applied') return action
          const dataUserId = await this.drafts.dataUserFor(userId, taxYear, action)
          if (action.screen === 'kapital' && await this.confirmationService.draftRestriction(dataUserId, taxYear, action.screen)) {
            changed = true
            return { ...action, status: 'superseded' }
          }
          const key = provenanceKey(action.screen, action.field, action.instance ?? undefined)
          const snapshot = action.undoSnapshot ?? [{ key, previousValue: null, appliedValue: action.newValue, previousMarking: null }]
          recordReceiptBaseline(prior, snapshot, remaining)
          // Older intermediate totals are history. A manual replacement also
          // owns the current answer, including its Yes/No companion.
          const currentTotal = !ACCUMULATING_KEYS.has(key) || await this.confirmationService.readMarkedValue(dataUserId, taxYear, key) === action.newValue
          const target = (action.person ?? 'A') + '.' + key
          if (remaining?.receiptId) {
            if (currentTotal && await this.retainOtherReceipts(dataUserId, taxYear, remaining.receiptId, snapshot, remaining.undoSnapshot ?? [])) takenBack.add(target)
            changed = true
            return remaining
          }
          // Main field first, companions after — the reverse of the apply order.
          const restore = currentTotal ? snapshot : []
          for (let i = restore.length - 1; i >= 0; i -= 1) {
            const entry = restore[i]!
            if (entry.appliedValue === 'Ja' && shared[action.person ?? 'A'].has(entry.key)) continue
            const current = await this.confirmationService.readMarkedValue(dataUserId, taxYear, entry.key).catch(() => undefined)
            // The user's own click in the app, not the owl: personal fields may be restored too.
            if (current !== entry.appliedValue) continue
            await this.confirmationService.restoreByAdvisor(dataUserId, taxYear, entry, { personalDataConsent: true })
            takenBack.add(target)
          }
          changed = true
          const { undoSnapshot: _consumed, ...rest } = action
          return { ...rest, status: 'undone', undoneAt }
        }
        const actions: StoredDraft[] = []
        for (const action of meta.actions ?? []) actions.push(await takeBack(action))
        const next: StoredMeta = {
          ...meta,
          ...(meta.action ? { action: await takeBack(meta.action) } : {}),
          ...(meta.actions ? { actions } : {}),
        }
        if (changed) await this.advisorRepo.updateMessageMeta(message.id, userId, next)
      }
      if (takenBack.size > 0) await this.auditService.append({ userId, action: 'WRITE', resource: 'beleg_zuordnung' })
      return takenBack.size
    })
  }
  /** Keep manual corrections. A still-current joint amount changes by the removed share alone. */
  private async retainOtherReceipts(userId: string, year: number, remainingId: string, before: readonly StoredUndo[], after: readonly StoredUndo[]): Promise<boolean> {
    let written = false
    for (const entry of after) {
      const expected = before.find(old => old.key === entry.key)?.appliedValue
      if (expected === undefined) continue
      const current = await this.confirmationService.readMarkedValue(userId, year, entry.key)
      if (current !== expected) continue
      await this.confirmationService.writeConfirmedByAdvisor(userId, year, entry.key, entry.appliedValue, expected, { kind: 'beleg', receiptId: remainingId }, { personalDataConsent: true })
      written = true
    }
    return written
  }
}
