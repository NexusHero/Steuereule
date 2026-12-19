import { Inject, Injectable } from '@nestjs/common'
import {
  ADVISOR_LEGAL_SOURCES,
  addAmounts,
  exactCentsFromText,
  amountCombination,
  dailyBenefitRecommendation,
  sameReceiptAgain,
  sickPayQuestionForUser,
  simulateAdvisorFieldDelta,
  simulatedDraftEffect,
  sumFieldCombination,
  type AdvisorActionProposal,
  type AdvisorMessageMeta,
} from '@steuereule/core'
import { newActionId } from '../../common/action-id.js'
import { assertAiWritable } from '../../common/ai-write-policy.js'
import { ConfirmationService } from '../../confirmation/confirmation.service.js'
import { checkPiiFree } from '../../ki/ki.adapter.js'
import type { DocumentDraftsInput, ReceiptProposalInput, StagedDraft, StagedDrafts } from '../../receipt/document-staging.port.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'
import { toPublicAction } from '../advisor-shared.js'
import { dailyBenefitContext, dailyBenefitPaths } from './daily-benefit-paths.js'
import { ACCUMULATING_KEYS, combinationDrafts, eurText, periodsApart } from './document-amounts.js'
import { DocumentDraftLookup } from './document-draft-lookup.js'
import { StagedMessageWriter } from './staged-message-writer.js'

const isReceiptAmount = (value: string) => /^\d+(?:\.\d{1,2})?$/.test(value)

/**
 * Drafts read from a receipt or another uploaded document (not the LStB), each staged as one owl message,
 * and how a document's amount meets what its field already holds (ADR-0092 §6).
 */
@Injectable()
export class ReceiptDraftStaging {
  constructor(
    @Inject(StagedMessageWriter) private readonly writer: StagedMessageWriter,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(DocumentDraftLookup) private readonly lookup: DocumentDraftLookup,
    @Inject(ConfirmationService) private readonly confirmationService: ConfirmationService,
  ) {}

  bankListHint(userId: string, taxYear: number) {
    return this.confirmationService.draftRestriction(userId, taxYear, 'kapital')
  }

  async stageReceiptProposal(userId: string, taxYear: number, input: ReceiptProposalInput): Promise<StagedDraft> {
    assertAiWritable(input.screen, input.field)
    for (const companionField of Object.keys(input.companionFields ?? {})) assertAiWritable(input.screen, companionField)
    checkPiiFree(input)
    await this.writer.ensureOwlModeOn(userId)

    const person = input.person ?? 'A'
    const dataUserId = input.digestUserId ?? userId
    const digest = await this.caseDigest.buildCaseDigest(dataUserId, taxYear)
    const invoice = input.companionFields?.['haushalt-handwerker-rechnungsbetrag']
    const counted = input.countedItems?.map((item, index) =>
      index === 0 && item.receiptId && isReceiptAmount(input.newValue)
        ? { ...item, contributionCents: exactCentsFromText(input.newValue), ...(invoice ? { invoiceCents: exactCentsFromText(invoice) } : {}) }
        : item)
    const proposal = (value: string, extra: Partial<AdvisorActionProposal> = {}): AdvisorActionProposal => {
      const sim = simulateAdvisorFieldDelta(digest, input.screen, input.field, value)
      return {
        actionId: newActionId(),
        status: 'pending',
        screen: input.screen,
        field: input.field,
        instance: null,
        // Person B's Werbungskosten go into B's own record (ADR-0092 §2).
        ...(person === 'B' ? { person: 'B' as const } : {}),
        ...(input.companionFields ? { companionFields: input.companionFields } : {}),
        label: input.label,
        previousValue: sim.previousValue,
        expectedPreviousValue: sim.previousValue,
        newValue: value,
        ...simulatedDraftEffect(sim),
        reason: input.reason,
        sourceId: input.sourceId,
        paragraph: ADVISOR_LEGAL_SOURCES[input.sourceId].paragraph,
        ...(input.receiptId ? { receiptId: input.receiptId } : {}),
        ...(input.fromOcr ? { confidenceStatus: 'pruefen' as const, fieldReason: 'ocr_source' as const } : {}),
        ...(counted ? { countedItems: counted } : {}),
        ...(input.receiptMark ? { receiptMark: input.receiptMark } : {}),
        ...extra,
      }
    }
    const target = { screen: input.screen, field: input.field, person }
    const existing = isReceiptAmount(input.newValue) ? await this.lookup.existingAmount(userId, taxYear, dataUserId, target, input.receiptId ?? null) : null
    // A sum's companions (a craftsman's invoice total) add up with it.
    const companionsAdded = async (): Promise<Record<string, string> | undefined> => {
      if (!input.companionFields) return undefined
      const entries: [string, string][] = []
      for (const [field, value] of Object.entries(input.companionFields)) {
        const key = `${input.screen}.${field}`
        if (!ACCUMULATING_KEYS.has(key) || !isReceiptAmount(value)) {
          entries.push([field, value])
          continue
        }
        const base = existing?.companions?.[field] ?? (await this.confirmationService.readRawValue(dataUserId, taxYear, key).catch(() => null))
        entries.push([field, base !== null && base !== undefined && isReceiptAmount(base) ? addAmounts(base, value) : value])
      }
      return Object.fromEntries(entries)
    }
    // A year's total built from several receipts (ADR-0092 §6): another receipt adds up without a question,
    // the same receipt again (a copy, a correction) asks „zusätzlich oder ersetzen?“. A field that holds one
    // value (a premium, a wage) asks whenever another source is in it.
    const sumField = ACCUMULATING_KEYS.has(`${input.screen}.${input.field}`)
    const how =
      existing === null
        ? 'write'
        : sumField
          ? sumFieldCombination(existing.value, input.newValue, existing.source, input.receiptMark !== undefined && sameReceiptAgain(input.receiptMark, existing.marks))
          : amountCombination(existing.value, input.newValue, existing.source)
    const drafts: AdvisorActionProposal[] = []
    if (how === 'write') drafts.push(proposal(input.newValue))
    else if (how === 'add') {
      const companions = await companionsAdded()
      const sum = addAmounts(existing!.value!, input.newValue)
      drafts.push(
        proposal(sum, {
          reason: `${input.reason} Bisher ${eurText(existing!.value!)}, dieser Beleg ${eurText(input.newValue)}: zusammen ${eurText(sum)}.`,
          ...(companions ? { companionFields: companions } : {}),
          ...(counted ? { countedItems: [...existing!.counted, ...counted] } : {}),
        }),
      )
    } else {
      const [add, replace] = combinationDrafts(proposal, input.label, existing!, input.newValue, counted)
      const companions = await companionsAdded()
      drafts.push({ ...add, ...(companions ? { companionFields: companions } : {}) }, replace)
    }

    // One draft, or the two ways „zusätzlich“ / „ersetzen“ as alternatives of one answer.
    const initialMeta: AdvisorMessageMeta = { sources: [input.sourceId], ...(drafts.length === 1 ? { action: drafts[0]! } : { actions: drafts }) }
    const { meta, message } = await this.writer.publish(userId, taxYear, initialMeta, { content: input.summaryText, engine: input.engine, estimateEffects: true, checkPii: false })
    return { action: toPublicAction((meta.action ?? meta.actions?.[0])!), assistantMessage: message }
  }

  /**
   * Drafts read from an uploaded document, for Person A or B, in one owl message (Zero-Write: nothing
   * is written until the user applies them). The LStB scan has its own path; this one is for other
   * forms such as the Swiss Lohnausweis.
   */
  async stageDocumentDrafts(userId: string, taxYear: number, input: DocumentDraftsInput): Promise<StagedDrafts> {
    for (const item of input.fields) assertAiWritable(item.screen ?? input.screen, item.field)
    await this.writer.ensureOwlModeOn(userId)

    const allowed = await this.editableFields(userId, taxYear, input)
    if (allowed.assistantMessage) return allowed
    const { hint, fields } = allowed
    const digest = await this.caseDigest.buildCaseDigest(input.digestUserId, taxYear)
    // An amount the field already holds from another source is never added to or overwritten silently
    // (ADR-0092 §6, finding N2): the user gets both ways as alternatives, „zusätzlich“ or „ersetzen“.
    const rawActions: AdvisorActionProposal[] = []
    for (const item of fields) {
      const screen = item.screen ?? input.screen
      const incoming = String(item.value)
      const draft = (value: string, extra: Partial<AdvisorActionProposal> = {}): AdvisorActionProposal => {
        const sim = simulateAdvisorFieldDelta(digest, screen, item.field, value)
        return {
          actionId: newActionId(),
          status: 'pending',
          screen,
          field: item.field,
          instance: item.instance ?? null,
          label: item.label,
          previousValue: sim.previousValue,
          expectedPreviousValue: sim.previousValue,
          newValue: value,
          ...simulatedDraftEffect(sim),
          reason: 'Vom Beleg gelesen',
          ...(item.countedItems ? { countedItems: item.countedItems } : {}),
          sourceId: input.sourceId,
          paragraph: ADVISOR_LEGAL_SOURCES[input.sourceId].paragraph,
          ...(input.receiptId ? { receiptId: input.receiptId } : {}),
          ...(input.person === 'B' ? { person: 'B' as const } : {}),
          confidenceStatus: item.status,
          fieldReason: item.reason,
          ...extra,
        }
      }
      const target = { screen, field: item.field, person: input.person, instance: item.instance ?? null }
      const existing = typeof item.value === 'number' ? await this.lookup.existingAmount(userId, taxYear, input.digestUserId, target, input.receiptId) : null
      // A sum of several documents (the self-borne medical costs) adds another one up; a single value asks (§6).
      const how =
        existing === null
          ? 'write'
          : ACCUMULATING_KEYS.has(`${screen}.${item.field}`)
            ? sumFieldCombination(existing.value, incoming, existing.source, false)
            : item.accumulate && existing.fromDocument && existing.source === 'other' && Number(existing.value) > 0 && Number(incoming) === Number(existing.value)
              ? 'ask'
              : amountCombination(existing.value, incoming, existing.source)
      if (how === 'write') {
        rawActions.push(draft(incoming))
        continue
      }
      // A second insurer's statement for another part of the year adds up; „ersetzen“ would delete the first
      // insurer's premium (real-data run). Both ways stay where the periods overlap, a period is unknown (a
      // correction of the same statement, N2) or the value was typed.
      if (how === 'ask' && item.accumulate === true && existing!.fromDocument && periodsApart(existing!.counted, item.countedItems, taxYear)) {
        const sum = addAmounts(existing!.value!, incoming)
        rawActions.push(
          draft(sum, {
            reason: `Schon eingetragen: ${existing!.value} aus einem anderen Beleg. Dieser Beleg gilt für einen anderen Zeitraum des Jahres (etwa eine zweite Kasse nach einem Wechsel): zusammen ${sum}.`,
            ...(item.countedItems ? { countedItems: [...existing!.counted, ...item.countedItems] } : {}),
          }),
        )
        continue
      }
      if (how === 'add') {
        const sum = addAmounts(existing!.value!, incoming)
        rawActions.push(draft(sum, { reason: `Vom Beleg gelesen: bisher ${existing!.value}, dazu ${incoming}.`, ...(item.countedItems ? { countedItems: [...existing!.counted, ...item.countedItems] } : {}) }))
        continue
      }
      rawActions.push(...combinationDrafts(draft, item.label, existing!, incoming, item.countedItems))
    }
    const question = await this.sickPayQuestion(taxYear, input)
    // A remark alone cannot establish the contractual claim. Ask first and offer no sickness deduction.
    const benefit = question !== null && input.dailyBenefit?.kind === 'accident' && input.dailyBenefit.amountChf !== null ? { kind: input.dailyBenefit.kind, amountChf: input.dailyBenefit.amountChf } : null
    const initialMeta: AdvisorMessageMeta = {
      sources: [input.sourceId],
      actions: rawActions,
      ...(benefit !== null ? { twoPaths: dailyBenefitPaths(benefit.kind, benefit.amountChf, input, dailyBenefitRecommendation(input.dailyBenefit, dailyBenefitContext(taxYear, input)) !== null) } : {}),
    }
    const content = [input.summaryText, question, hint].filter(Boolean).join('\n\n')
    const { meta, message } = await this.writer.publish(userId, taxYear, initialMeta, { content, engine: input.engine, estimateEffects: true, checkPii: true })
    return { actions: (meta.actions ?? []).map((a) => toPublicAction(a)), assistantMessage: message }
  }

  private async editableFields(userId: string, taxYear: number, input: DocumentDraftsInput) {
    const hint = input.fields.some(item => (item.screen ?? input.screen) === 'kapital')
      ? await this.bankListHint(input.digestUserId, taxYear) : null
    const fields = hint ? input.fields.filter(item => (item.screen ?? input.screen) !== 'kapital') : input.fields
    if (!fields.length && hint) {
      const { message } = await this.writer.publish(userId, taxYear, { sources: [input.sourceId], actions: [] },
        { content: hint, engine: input.engine, estimateEffects: false, checkPii: true })
      return { actions: [], assistantMessage: message, noValuesReason: 'bankliste' as const }
    }
    return { fields, hint }
  }

  /**
   * A Swiss wage statement does not say where a daily benefit in the gross wage came from (ADR-0093,
   * ADR-0072 Punkt 5): asked once, under the statement just read, while neither the source nor an amount
   * in the sickness or the accident field is recorded. Ziffer 8 and 9 of the statement give the AHV hint.
   */
  private async sickPayQuestion(taxYear: number, input: DocumentDraftsInput): Promise<string | null> {
    const wageStatement = input.fields.some((item) => (item.screen ?? input.screen) === 'chLohnausweis' && item.field === 'bruttolohn-total')
    if (!wageStatement && !input.dailyBenefit) return null
    const read = (field: string) => this.confirmationService.readRawValue(input.digestUserId, taxYear, `chLohnausweis.${field}`).catch(() => null)
    const [source, sickness, accident] = await Promise.all([read('taggeldQuelle'), read('steuerfreiesKrankentaggeldChf'), read('steuerfreiesUnfalltaggeldChf')])
    if (source !== null || sickness !== null || accident !== null) return null
    return sickPayQuestionForUser(input.dailyBenefit, dailyBenefitContext(taxYear, input))
  }
}
