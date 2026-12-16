import { Inject, Injectable } from '@nestjs/common'
import {
  ADVISOR_LEGAL_SOURCES,
  simulateAdvisorFieldDelta,
  simulatedDraftEffect,
  type AdvisorActionProposal,
  type AdvisorMessageMeta,
  type Cents,
  euroFromCents,
  majorText,
  type LstbCalculationTerm,
} from '@steuereule/core'
import { newActionId } from '../../common/action-id.js'
import { assertAiWritable } from '../../common/ai-write-policy.js'
import type { LstbScanBatchInput, StagedDrafts } from '../../receipt/document-staging.port.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'
import { toPublicAction } from '../advisor-shared.js'
import { combinationDrafts } from './document-amounts.js'
import { DocumentDraftLookup } from './document-draft-lookup.js'
import { StagedMessageWriter } from './staged-message-writer.js'

const EURO = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 })

/** Chat-facing reason of a scanned LStB proposal, e.g. „Zeile 23a (5.051,76 €) + Zeile 25 (…)“. */
function describeLstbCalculation(terms: readonly LstbCalculationTerm<Cents>[]): string {
  if (terms.length === 0) return 'Aus Lohnsteuerbescheinigung extrahierter Wert (§ 9 Abs. 1 EStG).'
  return `Aus Lohnsteuerbescheinigung: ${terms.map((t) => `Zeile ${t.line} (${EURO.format(euroFromCents(t.amount))})`).join(' + ')}`
}

/** The drafts of a scanned Lohnsteuerbescheinigung (#444), and their end once the LStB mask took them over. */
@Injectable()
export class LstbDraftStaging {
  constructor(
    @Inject(StagedMessageWriter) private readonly writer: StagedMessageWriter,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(DocumentDraftLookup) private readonly lookup: DocumentDraftLookup,
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
  ) {}

  async stageLstbScanBatch(userId: string, taxYear: number, input: LstbScanBatchInput): Promise<StagedDrafts> {
    for (const item of input.fields) {
      assertAiWritable('lstb', item.field)
    }
    await this.writer.ensureOwlModeOn(userId)

    const digest = await this.caseDigest.buildCaseDigest(input.digestUserId ?? userId, taxYear)
    const rawActions: AdvisorActionProposal[] = []
    // The drafts the LStB mask takes over itself; an alternative „zusätzlich“ is the chat's own choice.
    const scanActionIds: string[] = []
    for (const item of input.fields) {
      const valueStr = item.extracted.value !== null ? majorText(item.extracted.value) : ''
      const draft = (value: string, extra: Partial<AdvisorActionProposal> = {}): AdvisorActionProposal => {
        // A field the scan could not read has no value, so nothing to simulate.
        const sim = item.extracted.value !== null ? simulateAdvisorFieldDelta(digest, 'lstb', item.field, value) : null
        return {
          actionId: newActionId(),
          status: 'pending',
          screen: 'lstb',
          field: item.field,
          instance: null,
          // A partner's LStB writes into B's record and must not replace the user's own drafts.
          ...(input.person === 'B' ? { person: 'B' as const } : {}),
          label: item.label,
          previousValue: sim?.previousValue ?? null,
          expectedPreviousValue: sim?.previousValue ?? null,
          newValue: value,
          ...(sim ? simulatedDraftEffect(sim) : { beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0 }),
          reason: describeLstbCalculation(item.extracted.calculation),
          sourceId: 'estg-9-1',
          paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1'].paragraph,
          ...(input.receiptId ? { receiptId: input.receiptId } : {}),
          confidenceStatus: item.extracted.status,
          sourceLines: item.extracted.sourceLines,
          calculation: item.extracted.calculation.map(term => ({ ...term, amount: euroFromCents(term.amount) })),
          fieldReason: item.extracted.reason,
          ...extra,
        }
      }
      // The mask asks „hinzufügen oder ersetzen“ itself; the chat gets both ways as drafts (ADR-0092 §6).
      // Two employers can withhold the same amount, including Soli down to the cent.
      const existing =
        input.askCombination === true && item.extracted.value !== null && item.extracted.value > 0 && /^\d+(?:\.\d{1,2})?$/.test(valueStr)
          ? await this.lookup.existingAmount(userId, taxYear, input.digestUserId ?? userId, { screen: 'lstb', field: item.field, person: input.person ?? 'A' }, input.receiptId)
          : null
      if (existing?.source !== 'other' || !existing.value || !/^\d+(?:\.\d{1,2})?$/.test(existing.value) || Number(existing.value) === 0) {
        const plain = draft(valueStr)
        rawActions.push(plain)
        scanActionIds.push(plain.actionId)
        continue
      }
      const [add, replace] = combinationDrafts(draft, item.label, existing, valueStr, undefined)
      rawActions.push(add, replace)
      scanActionIds.push(replace.actionId)
    }

    const initialMeta: AdvisorMessageMeta = {
      sources: ['estg-9-1'],
      actions: rawActions,
      lstbScan: {
        receiptId: input.receiptId,
        stage: input.stage,
        taxYearOnDocument: input.taxYearOnDocument,
        ...(input.person !== undefined ? { person: input.person } : {}),
        actionIds: scanActionIds,
      },
    }
    const { meta, message } = await this.writer.publish(userId, taxYear, initialMeta, { content: input.summaryText, engine: input.engine, estimateEffects: false, checkPii: true })
    return { actions: (meta.actions ?? []).map((a) => toPublicAction(a)), assistantMessage: message }
  }

  /** The LStB mask took the scan over: its drafts count as applied, the chat's „zusätzlich“ alternatives as answered. */
  async markLstbActionsApplied(userId: string, taxYear: number, actionIds: readonly string[]): Promise<void> {
    if (actionIds.length === 0) return
    const targetIds = new Set(actionIds)
    const history = await this.advisorRepo.listForUserAndYear(userId, taxYear)
    const appliedAt = new Date().toISOString()

    for (const msg of history) {
      if (!msg.meta?.actions) continue
      let changed = false
      const hits = msg.meta.actions.some((a) => targetIds.has(a.actionId))
      const nextActions = msg.meta.actions.map((a) => {
        if (targetIds.has(a.actionId) && a.status === 'pending') {
          changed = true
          return { ...a, status: 'applied' as const, appliedAt }
        }
        // The mask took the scan over its own way: the chat's „zusätzlich“ alternative is answered too.
        if (hits && a.status === 'pending' && a.combination !== undefined) {
          changed = true
          return { ...a, status: 'superseded' as const }
        }
        return a
      })
      if (changed) {
        await this.advisorRepo.updateMessageMeta(msg.id, userId, { ...msg.meta, actions: nextActions })
      }
    }
  }
}
