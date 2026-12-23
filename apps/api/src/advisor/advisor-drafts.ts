import { type StoredUndo, type StoredDraft, type StoredMeta } from '../common/draft-money.js'
import { markedText, markedValue } from '../marking/marking-value.js'
import { orderAdvisorWrites } from './advisor-write-order.js'
import { euerYearOf, parseBookingDraft, serializeBookingDraft, ADVISOR_LEGAL_SOURCES, alternativeKeyOf, excludeEachOther, excludeByChoice, afterChoiceUndo, draftPersonKey, isNewRecordId, withTwoPathsGroup, provenanceKey, type AdvisorActionProposal, type AdvisorMessageMeta, type MarkedValue, type Screen } from '@steuereule/core'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { AuditService } from '../audit/audit.service.js'
import { LinkService } from '../link/link.service.js'
import { PersonalDataConsentService } from '../owl-mode/personal-data-consent.service.js'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../common/transaction-runner.js'
import { assertAiWritable } from '../common/ai-write-policy.js'
import { ConfirmationService, staleValueConflict } from '../confirmation/confirmation.service.js'
import { ConflictError, InvalidInputError, NotFoundError } from '../common/domain-error.js'
import { ADVISOR_REPOSITORY, type AdvisorChatMessageRecord, type AdvisorRepository } from './advisor.repository.js'
import type { AdvisorActionMutationResponseDto, ApplyBatchActionsDto, ApplyBatchActionsResponseDto } from './advisor-drafts.dto.js'
import { AdvisorEffectPreviewer } from './advisor-effect-previewer.js'
import { ResolvedDraft, toPublicAction, toMessageDto } from './advisor-shared.js'
import { CONFIRMED_DRAFT_EFFECTS, type ConfirmedDraftEffects } from './confirmed-draft-effects.js'
import type { OwlEffectRecord } from '../owl-effect/owl-effect.repository.js'

/**
 * Creates and removes the rows a draft prepared as new (ADR-0091): a child from its first name and
 * birth date, a rental object. `create` answers the new id, or null where the mask has no rows.
 */
export interface DraftRecords {
  create(dataUserId: string, taxYear: number, screen: Screen, values: Readonly<Record<string, string>>): Promise<string | null>
  remove(dataUserId: string, taxYear: number, screen: Screen, id: string): Promise<void>
}

/** Injection token of the rows the owl may create and remove for a draft. */
export const DRAFT_RECORDS = Symbol('DRAFT_RECORDS')

/** A field's record: whose data, which mask and which row — the part of the key before the field. */
const recordOf = (dataUserId: string, key: string): string => `${dataUserId}|${key.slice(0, key.lastIndexOf('.'))}`

/** A batch has one appliedAt. Match a peer only on the same person, exact field and written value. */
function sharedBatchWrites(action: StoredDraft, history: readonly AdvisorChatMessageRecord[]) {
  const owners = new Map<string, string>()
  if (!action.appliedAt || !action.undoSnapshot) return owners
  for (const { meta } of history) {
    for (const peer of [meta?.action, ...(meta?.actions ?? []), meta?.twoPaths?.safePath, meta?.twoPaths?.maxPath]) {
      if (!peer || peer.status !== 'applied' || peer.actionId === action.actionId || peer.appliedAt !== action.appliedAt) continue
      if ((peer.person ?? 'A') !== (action.person ?? 'A')) continue
      for (const entry of peer.undoSnapshot ?? []) {
        if (action.undoSnapshot.some(e => e.key === entry.key && e.appliedValue === entry.appliedValue)) owners.set(entry.key, peer.actionId)
      }
    }
  }
  return owners
}

/** The life of a draft after the owl proposed it: baseline, superseding, applying with a compare-and-set, undo and dismissal. */
@Injectable()
export class AdvisorDrafts {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(ConfirmationService) private readonly confirmationService: ConfirmationService,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    /** Whose data a person's draft writes (ADR-0054, ADR-0073). */
    @Inject(LinkService) private readonly link: LinkService,
    /** The consent to personal data for the owl (ADR-0091); read on every apply, so a revocation stops drafts at once. */
    @Inject(PersonalDataConsentService) private readonly personalDataConsent: PersonalDataConsentService,
    @Inject(DRAFT_RECORDS) private readonly records: DraftRecords,
    /** Records what each confirmed draft was worth (ADR-0120); without it nothing is recorded. */
    @Optional() @Inject(CONFIRMED_DRAFT_EFFECTS) private readonly effects?: ConfirmedDraftEffects,
    @Optional() @Inject(AdvisorEffectPreviewer) private readonly previewer?: AdvisorEffectPreviewer,
  ) {}

  /** What a draft aims at: the field, and for Person B that it is B's field, not the user's. */
  targetKeyOf(action: Pick<AdvisorActionProposal, 'screen' | 'field' | 'instance' | 'person'>): string {
    return draftPersonKey(action.person, provenanceKey(action.screen, action.field, action.instance ?? undefined))
  }

  /** The user whose fields the draft writes. A refusal (B has an own account now) reaches the client as it stands. */
  async dataUserFor(userId: string, taxYear: number, action: Pick<AdvisorActionProposal, 'person'>): Promise<string> {
    return this.link.dataUser(userId, taxYear, action.person ?? 'A')
  }

  async editableTargets(userId: string, taxYear: number, meta: AdvisorMessageMeta) {
    const paths = meta.twoPaths
    const blockedPath = paths?.safePath.screen === 'kapital' || paths?.maxPath.screen === 'kapital'
    const hasCapital = blockedPath || meta.action?.screen === 'kapital' || meta.actions?.some(a => a.screen === 'kapital')
    const hint = hasCapital ? await this.confirmationService.draftRestriction(userId, taxYear, 'kapital') : null
    if (!hint) return { meta, hint: '' }
    const filtered: AdvisorMessageMeta = {
      ...meta,
      action: meta.action?.screen === 'kapital' ? undefined : meta.action,
      actions: meta.actions?.filter(a => a.screen !== 'kapital'),
      twoPaths: blockedPath ? undefined : paths,
    }
    return { meta: filtered, hint: '\n\n' + hint }
  }

  async supersedeAnnualDrafts(userId: string, taxYear: number) {
    await this.updateAlternatives(userId, taxYear, draft =>
      draft.screen === 'kapital' && (draft.status === 'pending' || draft.status === 'undone' || draft.status === 'applied')
        ? { ...draft, status: 'superseded' } : draft)
  }

  collectPendingTargetKeys(meta: AdvisorMessageMeta | null): Map<string, Set<string>> {
    const targets = new Map<string, Set<string>>()
    for (const action of [meta?.action, ...(meta?.actions ?? []), meta?.twoPaths?.safePath, meta?.twoPaths?.maxPath]) {
      if (action?.status !== 'pending') continue
      const key = this.targetKeyOf(action)
      const choices = targets.get(key) ?? new Set<string>()
      choices.add(action.newValue)
      targets.set(key, choices)
    }
    return targets
  }

  async enrichSingleDraft(
    userId: string,
    taxYear: number,
    draft: AdvisorActionProposal,
  ): Promise<AdvisorActionProposal> {
    const consent = await this.personalDataConsent.hasConsent(userId)
    assertAiWritable(draft.screen, draft.field, undefined, consent)
    const dataUserId = await this.dataUserFor(userId, taxYear, draft)
    const key = provenanceKey(draft.screen, draft.field, draft.instance ?? undefined)
    const rawPreviousValue = await this.readBaseline(dataUserId, taxYear, key, draft.expectedPreviousValue)
    let companionExpectedValues: Record<string, string | null> | undefined
    if (draft.companionFields) {
      companionExpectedValues = {}
      for (const companionField of Object.keys(draft.companionFields)) {
        assertAiWritable(draft.screen, companionField, undefined, consent)
        const companionKey = provenanceKey(draft.screen, companionField, draft.instance ?? undefined)
        companionExpectedValues[companionField] = (await this.readBaseline(dataUserId, taxYear, companionKey, null)) ?? null
      }
    }
    return {
      ...draft,
      // The engine only knows the user's own figures; Person B's previous value is read here.
      ...(draft.person === 'B' ? { previousValue: rawPreviousValue ?? null } : {}),
      expectedPreviousValue: rawPreviousValue ?? null,
      ...(companionExpectedValues ? { companionExpectedValues } : {}),
      paragraph: draft.paragraph ?? ADVISOR_LEGAL_SOURCES[draft.sourceId].paragraph,
    }
  }

  /** A field that does not exist yet (e.g. no commute record) has no baseline; the draft's own one stands. */
  async readBaseline(
    userId: string,
    taxYear: number,
    key: string,
    fallback: string | null | undefined,
  ): Promise<string | null | undefined> {
    const current = await this.storedBaseline(userId, taxYear, key)
    return current === undefined ? fallback : markedText(current)
  }

  private async storedBaseline(userId: string, taxYear: number, key: string): Promise<MarkedValue | undefined> {
    try {
      return await this.confirmationService.readMarkedValue(userId, taxYear, key)
    } catch (error) {
      if (error instanceof InvalidInputError || error instanceof NotFoundError) return undefined
      throw error
    }
  }

  async enrichDraftsWithRawBaseline(
    userId: string,
    taxYear: number,
    meta: AdvisorMessageMeta,
  ): Promise<AdvisorMessageMeta> {
    let nextMeta: AdvisorMessageMeta = meta
    if (nextMeta.action) {
      nextMeta = {
        ...nextMeta,
        action: await this.enrichSingleDraft(userId, taxYear, nextMeta.action),
      }
    }
    if (nextMeta.actions) {
      nextMeta = {
        ...nextMeta,
        actions: await Promise.all(nextMeta.actions.map((a) => this.enrichSingleDraft(userId, taxYear, a))),
      }
    }
    if (nextMeta.twoPaths) {
      const [safePath, maxPath] = await Promise.all([
        this.enrichSingleDraft(userId, taxYear, nextMeta.twoPaths.safePath),
        this.enrichSingleDraft(userId, taxYear, nextMeta.twoPaths.maxPath),
      ])
      nextMeta = {
        ...nextMeta,
        twoPaths: {
          ...nextMeta.twoPaths,
          safePath,
          maxPath: {
            ...maxPath,
            evidenceHint: nextMeta.twoPaths.maxPath.evidenceHint,
          },
        },
      }
    }
    return nextMeta
  }

  async supersedePendingDraftsForSameTargets(
    userId: string,
    taxYear: number,
    targetKeys: ReadonlyMap<string, ReadonlySet<string>>,
  ): Promise<AdvisorChatMessageRecord[]> {
    if (!targetKeys.size) return []
    return this.updateAlternatives(userId, taxYear, proposal => {
      if (proposal.status !== 'pending' && proposal.status !== 'undone' && !proposal.supersededBy?.length) return proposal
      const replaced = targetKeys.has(this.targetKeyOf(proposal)) ||
        Object.entries(proposal.companionFields ?? {}).some(([field, value]) => {
          const choices = targetKeys.get(this.targetKeyOf({ ...proposal, field }))
          return choices !== undefined && !choices.has(markedText(value)!)
        })
      if (!replaced) return proposal
      const { supersededBy: _obsolete, ...rest } = proposal
      return { ...rest, status: 'superseded' }
    })
  }

  private async updateAlternatives(
    userId: string, taxYear: number, change: (proposal: StoredDraft) => StoredDraft,
    records?: readonly AdvisorChatMessageRecord[],
  ): Promise<AdvisorChatMessageRecord[]> {
    const changedMessages: AdvisorChatMessageRecord[] = []
    const history = records ?? await this.advisorRepo.listForUserAndYear(userId, taxYear)
    for (const msg of history) {
      if (!msg.meta) continue
      let changed = false
      let updatedMeta = msg.meta

      const update = (proposal: StoredDraft): StoredDraft => {
        const next = change(proposal)
        if (next !== proposal) changed = true
        return next
      }

      if (updatedMeta.action) {
        updatedMeta = { ...updatedMeta, action: update(updatedMeta.action) }
      }
      if (updatedMeta.actions) {
        updatedMeta = { ...updatedMeta, actions: updatedMeta.actions.map(update) }
      }
      if (updatedMeta.twoPaths) {
        // A comparison stored before alternative groups existed still has its two paths exclude each other.
        const grouped = withTwoPathsGroup(updatedMeta.twoPaths)
        const nextSafe = update(grouped.safePath)
        const nextMax = update(grouped.maxPath)
        updatedMeta = {
          ...updatedMeta,
          twoPaths: {
            ...updatedMeta.twoPaths,
            safePath: nextSafe,
            maxPath: {
              ...nextMax,
              evidenceHint: updatedMeta.twoPaths.maxPath.evidenceHint,
            },
          },
        }
      }

      if (changed) {
        changedMessages.push(await this.advisorRepo.updateMessageMeta(msg.id, userId, updatedMeta))
      }
    }
    return changedMessages
  }

  findActionInMeta(
    meta: StoredMeta | null,
    actionId: string,
  ): StoredDraft | null {
    if (!meta) return null
    if (meta.action?.actionId === actionId) return meta.action
    const inActions = meta.actions?.find((a) => a.actionId === actionId)
    if (inActions) return inActions
    if (meta.twoPaths?.safePath.actionId === actionId) return withTwoPathsGroup(meta.twoPaths).safePath
    if (meta.twoPaths?.maxPath.actionId === actionId) return withTwoPathsGroup(meta.twoPaths).maxPath
    return null
  }

  replaceActionInMeta(
    meta: StoredMeta,
    updatedAction: StoredDraft,
  ): StoredMeta {
    if (meta.action?.actionId === updatedAction.actionId) {
      return { ...meta, action: updatedAction }
    }
    if (meta.actions?.some((a) => a.actionId === updatedAction.actionId)) {
      return {
        ...meta,
        actions: meta.actions.map((a) => (a.actionId === updatedAction.actionId ? updatedAction : a)),
      }
    }
    if (meta.twoPaths) {
      if (meta.twoPaths.safePath.actionId === updatedAction.actionId) {
        return {
          ...meta,
          twoPaths: {
            ...meta.twoPaths,
            safePath: updatedAction,
          },
        }
      }
      if (meta.twoPaths.maxPath.actionId === updatedAction.actionId) {
        return {
          ...meta,
          twoPaths: {
            ...meta.twoPaths,
            maxPath: {
              ...updatedAction,
              evidenceHint: meta.twoPaths.maxPath.evidenceHint,
            },
          },
        }
      }
    }
    return meta
  }

  assertActionApplicable(action: StoredDraft, personalDataConsent = false): void {
    if (action.status === 'applied') {
      throw new ConflictError('ADVISOR_ACTION_ALREADY_APPLIED', 'Dieser Vorschlag wurde bereits übernommen.')
    }
    if (action.status === 'superseded') {
      throw new ConflictError('ADVISOR_ACTION_SUPERSEDED', action.supersededBy?.length
        ? 'Du hast die andere Angabe gewählt. Mache die Übernahme zuerst rückgängig.'
        : 'Dieser Entwurf wurde durch einen neueren Vorschlag ersetzt.')
    }
    if (action.status === 'dismissed') {
      throw new ConflictError('ADVISOR_ACTION_DISMISSED', 'Dieser Entwurf wurde bereits verworfen.')
    }
    assertAiWritable(action.screen, action.field, undefined, personalDataConsent)
    for (const companionField of Object.keys(action.companionFields ?? {})) assertAiWritable(action.screen, companionField, undefined, personalDataConsent)
  }

  async findDraft(userId: string, taxYear: number, actionId: string): Promise<Omit<ResolvedDraft, 'dataUserId'>> {
    const messageRecord = await this.advisorRepo.findMessageByActionId(userId, taxYear, actionId)
    const action = messageRecord?.meta ? this.findActionInMeta(messageRecord.meta, actionId) : null
    if (!messageRecord || !action) {
      throw new NotFoundError('ADVISOR_ACTION_NOT_FOUND', `Aktion "${actionId}" wurde nicht gefunden.`)
    }
    return { messageRecord, action, key: provenanceKey(action.screen, action.field, action.instance ?? undefined) }
  }

  /** A draft about to touch the return, with whose data it writes. */
  async resolveDraft(userId: string, taxYear: number, actionId: string): Promise<ResolvedDraft> {
    const draft = await this.findDraft(userId, taxYear, actionId)
    return { ...draft, dataUserId: await this.dataUserFor(userId, taxYear, draft.action) }
  }

  /**
   * Every field a draft writes, with the value it must still hold. After a stale conflict the
   * client can re-baseline a field by naming the value it now holds (from the 409 details);
   * the write stays a compare-and-set, so a further change in between still fails.
   */
  writePlan(
    draft: ResolvedDraft,
    acknowledged: Readonly<Record<string, string | null>> | undefined,
  ): Array<{ key: string; newValue: NonNullable<MarkedValue>; expected: MarkedValue }> {
    const key = draft.key
    const action = draft.action
    const baseline = (writeKey: string, own: MarkedValue): MarkedValue => {
      if (!acknowledged || !Object.hasOwn(acknowledged, writeKey)) return own
      try {
        return markedValue(writeKey, acknowledged[writeKey] ?? null)
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        throw new InvalidInputError('FIELD_VALUE_INVALID', 'Der bestätigte Vergleichswert ist kein gültiger Betrag.')
      }
    }
    const companions = Object.entries(action.companionFields ?? {}).map(([field, newValue]) => {
      const companionKey = provenanceKey(action.screen, field, action.instance ?? undefined)
      return { key: companionKey, newValue, expected: baseline(companionKey, action.companionExpectedValues?.[field] ?? null) }
    })
    return [
      ...companions,
      {
        key,
        newValue: action.newValue,
        // `previousValue` is display text ("0 €"); it is only a baseline for drafts stored before raw baselines existed.
        expected: baseline(key, action.expectedPreviousValue !== undefined ? action.expectedPreviousValue : action.previousValue),
      },
    ]
  }

  async collectStaleConflicts(
    taxYear: number,
    plans: ReadonlyArray<{ actionId: string; dataUserId: string; fresh?: boolean; writes: ReadonlyArray<{ key: string; expected: MarkedValue; newValue?: NonNullable<MarkedValue> | undefined }> }>,
  ): Promise<Array<{ actionId: string; key: string; currentValue: string | null }>> {
    const conflicts: Array<{ actionId: string; key: string; currentValue: string | null }> = []
    for (const plan of plans) {
      // A row this batch has just created holds nothing anyone could have changed (ADR-0091).
      if (plan.fresh === true) continue
      for (const write of plan.writes) {
        const currentValue = (await this.confirmationService.readMarkedValue(plan.dataUserId, taxYear, write.key)) ?? null
        // A field that meanwhile holds exactly what the draft writes overwrites nothing (two receipts
        // both opening „Krankheitskosten: Ja“): no conflict to show.
        if (currentValue !== write.expected && currentValue !== (write.newValue ?? undefined)) conflicts.push({ actionId: plan.actionId, key: write.key, currentValue: markedText(currentValue) })
      }
    }
    return conflicts
  }

  /**
   * Turbo mode: applies every pending draft of one answer as one batch, as if the user had tapped
   * "apply all". Nothing is forced: a stale field, a clash or a refused write leaves all drafts as
   * they are, pending, for the user to decide. Two-path proposals always wait for a choice.
   */
  async applyPendingOf(userId: string, taxYear: number, message: AdvisorChatMessageRecord): Promise<AdvisorChatMessageRecord | null> {
    const pending = [message.meta?.action, ...(message.meta?.actions ?? [])].filter((a): a is StoredDraft => a?.status === 'pending')
    if (pending.length === 0 || pending.some((action) => action.confidenceStatus === 'pruefen')) return null
    try {
      await this.applyBatch(userId, taxYear, { drafts: pending.map((a) => ({ actionId: a.actionId })) })
    } catch (error) {
      if (error instanceof ConflictError || error instanceof InvalidInputError || error instanceof NotFoundError) return null
      throw error
    }
    const applied = await this.advisorRepo.findMessage(message.id, userId)
    if (!applied?.meta) return null
    return this.advisorRepo.updateMessageMeta(applied.id, userId, { ...applied.meta, turbo: true })
  }

  async applyAction(userId: string, taxYear: number, actionId: string): Promise<AdvisorActionMutationResponseDto> {
    const result = await this.applyBatch(userId, taxYear, { drafts: [{ actionId }] })
    return { message: result.messages[0]!, action: result.actions[0]! }
  }

  /** Detect conflicting writes even when one target is an implicit companion field. */
  private checkWrites(actions: readonly StoredDraft[]) {
    const seen = new Map<string, StoredDraft['newValue']>()
    for (const action of actions) {
      if (actions.length > 1 && action.confidenceStatus === 'pruefen') {
        throw new ConflictError('ADVISOR_REVIEW_REQUIRED', 'Prüfe unsichere Belegwerte einzeln vor der Übernahme.')
      }
      for (const [field, value] of [...Object.entries(action.companionFields ?? {}), [action.field, action.newValue] as const]) {
        const key = this.targetKeyOf({ ...action, field })
        if (seen.has(key) && seen.get(key) !== value) {
          throw new ConflictError('ADVISOR_BATCH_TARGET_CONFLICT', 'Die Entwürfe enthalten widersprüchliche Angaben. Bitte korrigiere sie zuerst.')
        }
        seen.set(key, value)
      }
    }
  }

  private reviewedDraft(draft: ResolvedDraft, entry: string | undefined, year: number, count: number): ResolvedDraft {
    if (entry === undefined) return draft
    const { action } = draft
    if (count !== 1 || action.screen !== 'buchung' || action.field !== 'entry' || action.status !== 'pending') {
      throw new InvalidInputError('BOOKING_DRAFT_INVALID', 'Bitte prüfe eine offene Buchung einzeln.')
    }
    const original = parseBookingDraft(typeof action.newValue === 'string' ? action.newValue : '')
    const review = parseBookingDraft(entry)
    if (!original.ok || !review.ok || !review.draft.date.startsWith(`${year}-`)) {
      throw new InvalidInputError('BOOKING_DRAFT_INVALID', 'Prüfe das Zahlungsdatum, die Konten und die Beträge.')
    }
    // Preserve the draft reference, asset, recurring payment, text and all other information not shown in the editor.
    const { date, documentNumber, lines } = review.draft
    if (lines.length !== original.draft.lines.length || lines.some((line, i) => line.side !== original.draft.lines[i]?.side || line.amountIs !== original.draft.lines[i]?.amountIs)) {
      throw new InvalidInputError('BOOKING_DRAFT_INVALID', 'Die Buchungszeilen müssen zum Entwurf passen.')
    }
    const { regularPayment } = original.draft
    if (regularPayment && euerYearOf({ date, regularPayment }) !== euerYearOf({ date: original.draft.date, regularPayment })) {
      throw new InvalidInputError('BOOKING_DRAFT_INVALID', 'Das neue Zahlungsdatum ändert das EÜR-Jahr. Prüfe Fälligkeit und Zeitraum in einem neuen Entwurf.')
    }
    const newValue = serializeBookingDraft({ ...original.draft, date, documentNumber, lines })
    return { ...draft, action: { ...action, newValue } }
  }

  private batchActionIds(dto: ApplyBatchActionsDto) {
    const actionIds = dto.drafts.map((d) => d.actionId)
    if (new Set(actionIds).size !== actionIds.length) {
      throw new InvalidInputError('ADVISOR_BATCH_DUPLICATE_ACTION', 'Eine Aktion ist doppelt im Batch enthalten.')
    }
    return actionIds
  }

  private async resolveBatch(userId: string, taxYear: number, dto: ApplyBatchActionsDto, consent: boolean, mode: 'preview' | 'apply') {
    const resolve = async ({ actionId, reviewedBooking }: ApplyBatchActionsDto['drafts'][number]) =>
      this.reviewedDraft(await this.resolveDraft(userId, taxYear, actionId), reviewedBooking, taxYear, dto.drafts.length)
    // Report the first invalid selection in input order, even when preview lookups finish out of order.
    // Inside the transaction we can stop reading at the first conflict.
    const previews = mode === 'preview' ? await Promise.allSettled(dto.drafts.map(resolve)) : null
    const drafts: ResolvedDraft[] = []
    const targetKeys = new Set<string>()
    const alternativeKeys = new Set<string>()
    for (const [index, item] of dto.drafts.entries()) {
      const preview = previews?.[index]
      if (preview?.status === 'rejected') throw preview.reason
      const draft = preview ? preview.value : await resolve(item)
      this.assertActionApplicable(draft.action, consent)
      const targetKey = this.targetKeyOf(draft.action)
      if (targetKeys.has(targetKey)) {
        throw new ConflictError('ADVISOR_BATCH_TARGET_CONFLICT', `Mehrere Entwürfe im Batch zielen auf dasselbe Feld "${draft.key}".`)
      }
      targetKeys.add(targetKey)
      if (draft.action.alternativeGroup !== undefined) {
        const alternativeKey = alternativeKeyOf(draft.action)
        if (alternativeKeys.has(alternativeKey)) {
          throw new ConflictError('ADVISOR_BATCH_ALTERNATIVE_CONFLICT', 'Wähle einen der Wege — beide zusammen geht nicht.')
        }
        alternativeKeys.add(alternativeKey)
      }
      drafts.push(draft)
    }
    this.checkWrites(drafts.map(draft => draft.action))
    return drafts
  }

  async previewBatch(userId: string, taxYear: number, dto: ApplyBatchActionsDto) {
    this.batchActionIds(dto)
    const consent = await this.personalDataConsent.hasConsent(userId)
    const drafts = await this.resolveBatch(userId, taxYear, dto, consent, 'preview')
    const actions = drafts.map((draft) => draft.action)
    if (!this.previewer || actions.some((action) => isNewRecordId(action.instance))) return { kind: 'not-computable' }
    const conflicts = await this.collectStaleConflicts(taxYear, drafts.map((draft) => ({
      actionId: draft.action.actionId, dataUserId: draft.dataUserId, writes: this.writePlan(draft, undefined),
    })))
    if (conflicts.length) throw new ConflictError('ADVISOR_ACTION_STALE_CONFLICT', 'Zwischenzeitlich geänderte Felder zuerst prüfen.', { conflicts })
    return this.previewer.previewTogether(userId, taxYear, actions.map((action) => ({
      screen: action.screen, instance: action.instance, ...(action.person ? { person: action.person } : {}),
      values: [...Object.entries(action.companionFields ?? {}), [action.field, action.newValue]] as [string, NonNullable<MarkedValue>][],
    })))
  }

  /** Apply as one transaction, checking all stale fields before writing any. */
  async applyBatch(userId: string, taxYear: number, dto: ApplyBatchActionsDto): Promise<ApplyBatchActionsResponseDto> {
    const actionIds = this.batchActionIds(dto)
    const effects = dto.drafts.some((item) => item.reviewedBooking !== undefined) ? [] : await this.previewConfirmedEffects(userId, taxYear, actionIds)
    return this.transactions.run(async () => {
      const consent = await this.personalDataConsent.hasConsent(userId)
      const drafts = await this.resolveBatch(userId, taxYear, dto, consent, 'apply')

      // Rows the owl prepared as new are created now, once per answer and placeholder (ADR-0091).
      const created = await this.createNewRecords(taxYear, drafts)
      const placed = drafts.map((draft) => this.placeOnCreatedRecord(draft, created))
      // After creation, pending siblings address the actual row instead of its placeholder.
      if (created.size) this.checkWrites(placed.map(draft => draft.action))
      const plans = placed.map((draft, i) => ({
        draft,
        actionId: draft.action.actionId,
        dataUserId: draft.dataUserId,
        fresh: created.has(this.placeholderKey(drafts[i]!)),
        writes: this.writePlan(draft, dto.drafts[i]!.acknowledgedCurrentValues),
      }))
      const conflicts = await this.collectStaleConflicts(taxYear, plans)
      if (conflicts.length > 0) {
        const first = conflicts[0]!
        throw new ConflictError(
          'ADVISOR_ACTION_STALE_CONFLICT',
          conflicts.length === 1
            ? `Das Feld "${first.key}" wurde zwischenzeitlich manuell geändert.`
            : `${conflicts.length} Felder wurden zwischenzeitlich manuell geändert.`,
          { conflicts },
        )
      }

      // Recorded on the draft itself, next to field, values, legal source and engine: together with
      // the audit row this answers "which AI suggestion changed which field when" (StBerG), while
      // the audit table keeps carrying no value-bearing column (REQ-004.5).
      const appliedAt = new Date().toISOString()
      const appliedActions: StoredDraft[] = []
      // The first write to a record that does not exist yet creates it with its defaults (a commute
      // record starts with Mon–Fri), so a sibling field of the same draft no longer holds the value
      // it had when the draft was made. All baselines were checked above, inside this transaction;
      // for a record this batch has already written to, the comparison uses what is there now.
      const writtenRecords = new Set<string>()
      // The other drafts of the same answers, as they read before these writes (C3).
      const siblings = await this.siblingBaselines(userId, taxYear, placed, plans)
      const snapshots = plans.map((): StoredUndo[] => [])
      const batchWrites = plans.flatMap(({ writes }, index) => writes.map(write => ({ ...write, index })))
      for (const write of orderAdvisorWrites(batchWrites)) {
        const { draft, fresh } = plans[write.index]!
        const record = recordOf(draft.dataUserId, write.key)
        const current = (await this.confirmationService.readMarkedValue(draft.dataUserId, taxYear, write.key)) ?? null
        const expected = fresh || writtenRecords.has(record) || current === write.newValue ? current : write.expected
        snapshots[write.index]!.push(
          await this.confirmationService.writeConfirmedByAdvisor(
            draft.dataUserId, taxYear, write.key, write.newValue, expected,
            draft.action.receiptId ? { kind: 'beleg', receiptId: draft.action.receiptId } : undefined,
            { personalDataConsent: consent },
          ),
        )
        writtenRecords.add(record)
      }
      for (const [index, { draft, fresh }] of plans.entries()) {
        const undoSnapshot = snapshots[index]!
        const { undoneAt: _previousUndo, ...reapplicable } = draft.action
        appliedActions.push({
          ...reapplicable,
          ...(fresh && created.get(this.placeholderKey(drafts[index]!))?.creator === draft.action.actionId ? { createdRecord: true as const } : {}),
          status: 'applied',
          appliedAt,
          previousValue: undoSnapshot.find(entry => entry.key === draft.key)!.previousValue,
          undoSnapshot,
        })
      }

      // Drafts flip to "applied" only once every field write went through.
      const updatedMessages = new Map<string, AdvisorChatMessageRecord>()
      for (const [i, applied] of appliedActions.entries()) {
        const record = updatedMessages.get(drafts[i]!.messageRecord.id) ?? drafts[i]!.messageRecord
        const persisted = await this.advisorRepo.updateMessageMeta(record.id, userId, this.replaceActionInMeta(record.meta!, applied))
        updatedMessages.set(persisted.id, persisted)
      }
      await this.settleSiblings(userId, taxYear, siblings, created, updatedMessages)

      const retired = await this.updateAlternatives(userId, taxYear, proposal => {
        const ids = appliedActions.filter(choice => choice.actionId !== proposal.actionId && excludeEachOther(choice, proposal))
          .map(choice => choice.actionId)
        return excludeByChoice(proposal, ids)
      })
      for (const message of retired) {
        if (updatedMessages.has(message.id)) updatedMessages.set(message.id, message)
      }
      await this.auditService.append({
        userId,
        action: 'WRITE',
        resource: drafts.length === 1 ? 'berater_aktion' : 'berater_batch_aktion',
        source: 'Assistent: SteuerEule',
      })
      await this.effects?.record(effects)

      return {
        actions: appliedActions.map(toPublicAction),
        messages: [...updatedMessages.values()].map(toMessageDto),
      }
    })
  }

  /**
   * The effect of the drafts about to be confirmed, computed by the server before the confirming transaction
   * opens (a preview rolls back its own). A draft that cannot be found or previewed records nothing; the
   * confirmation reports its own error.
   */
  private async previewConfirmedEffects(userId: string, taxYear: number, actionIds: readonly string[]): Promise<readonly OwlEffectRecord[]> {
    if (this.effects === undefined || this.transactions.isActive()) return []
    try {
      const found = await Promise.all(actionIds.map((id) => this.findDraft(userId, taxYear, id)))
      return await this.effects.preview(userId, taxYear, found.map((draft) => draft.action).filter((action) => action.status === 'pending' || action.status === 'undone'))
    } catch (error) {
      if (error instanceof ConflictError || error instanceof InvalidInputError || error instanceof NotFoundError) return []
      throw error
    }
  }

  /** Which new row a draft means: its answer, whose data, the mask and the placeholder („neu:1“). */
  private placeholderKey(draft: ResolvedDraft): string {
    return `${draft.messageRecord.id}|${draft.dataUserId}|${draft.action.screen}|${draft.action.instance ?? ''}`
  }

  /**
   * Creates the rows the batch's drafts prepared as new, one per answer and placeholder. A child is
   * created by the draft that names it and its birth date; another draft for the same new child
   * waits for that one (it is applied in the same batch, or before).
   */
  private async createNewRecords(taxYear: number, drafts: readonly ResolvedDraft[]): Promise<Map<string, { id: string; creator: string }>> {
    const created = new Map<string, { id: string; creator: string }>()
    const fresh = drafts.filter((draft) => isNewRecordId(draft.action.instance))
    const valuesOf = (draft: ResolvedDraft): Record<string, string> => {
      // Row creation only needs the child's name and birth date. Amounts follow in the normal write plan.
      const { action } = draft
      return Object.fromEntries(Object.entries({ ...action.companionFields, [action.field]: action.newValue })
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    }
    const canCreate = (draft: ResolvedDraft): boolean => draft.action.screen !== 'kind' || (valuesOf(draft).firstName !== undefined && valuesOf(draft).geburtsdatum !== undefined)
    for (const draft of [...fresh.filter(canCreate), ...fresh.filter((d) => !canCreate(d))]) {
      const key = this.placeholderKey(draft)
      if (created.has(key)) continue
      if (!canCreate(draft)) {
        throw new ConflictError('ADVISOR_RECORD_NOT_CREATED', 'Übernimm zuerst den Entwurf, der das Kind mit Vorname und Geburtsdatum anlegt.')
      }
      const id = await this.records.create(draft.dataUserId, taxYear, draft.action.screen, valuesOf(draft))
      if (id === null) throw new InvalidInputError('ADVISOR_RECORD_NOT_CREATED', 'Dieser Eintrag lässt sich hier nicht neu anlegen.')
      created.set(key, { id, creator: draft.action.actionId })
    }
    return created
  }

  /** A draft for a row created in this batch, addressed to that row. */
  private placeOnCreatedRecord(draft: ResolvedDraft, created: ReadonlyMap<string, { id: string; creator: string }>): ResolvedDraft {
    const row = created.get(this.placeholderKey(draft))
    if (row === undefined) return draft
    const action = { ...draft.action, instance: row.id }
    return { ...draft, action, key: provenanceKey(action.screen, action.field, row.id) }
  }

  /**
   * The pending drafts of the same answers that are not in this batch, with what their fields hold
   * before the batch writes (C3). The first write to a record that does not exist yet creates it
   * with its defaults (a commute record starts with 0 sick days); a sibling draft from the same
   * answer must not see that as a manual change.
   */
  private async siblingBaselines(
    userId: string,
    taxYear: number,
    batch: readonly ResolvedDraft[],
    plans: ReadonlyArray<{ dataUserId: string; writes: ReadonlyArray<{ key: string }> }>,
  ): Promise<Array<{ messageId: string; draft: ResolvedDraft; before: Map<string, MarkedValue> }>> {
    const inBatch = new Set(batch.map((draft) => draft.action.actionId))
    const touched = new Set(plans.flatMap((plan) => plan.writes.map((write) => recordOf(plan.dataUserId, write.key))))
    const result: Array<{ messageId: string; draft: ResolvedDraft; before: Map<string, MarkedValue> }> = []
    const messages = new Map(batch.map((draft) => [draft.messageRecord.id, draft.messageRecord]))
    for (const message of messages.values()) {
      const pending = [message.meta?.action, ...(message.meta?.actions ?? [])].filter(
        (a): a is StoredDraft => a !== undefined && a.status === 'pending' && !inBatch.has(a.actionId),
      )
      for (const action of pending) {
        let dataUserId: string
        try {
          dataUserId = await this.dataUserFor(userId, taxYear, action)
        } catch {
          continue
        }
        const draft: ResolvedDraft = { messageRecord: message, action, dataUserId, key: provenanceKey(action.screen, action.field, action.instance ?? undefined) }
        const before = new Map<string, MarkedValue>()
        // An excluded alternative becomes available only after undo restores the old values.
        const blocked = batch.some(other => excludeEachOther(other.action, action))
        for (const write of blocked ? [] : this.writePlan(draft, undefined)) {
          if (!touched.has(recordOf(dataUserId, write.key))) continue
          before.set(write.key, (await this.storedBaseline(dataUserId, taxYear, write.key)) ?? null)
        }
        result.push({ messageId: message.id, draft, before })
      }
    }
    return result
  }

  /**
   * After the batch: a sibling draft whose field the batch changed without writing it (a default of a
   * new record) takes the new value as its baseline, and a sibling of a new row is addressed to it.
   * A field changed by anyone else stays a conflict, as before.
   */
  private async settleSiblings(
    userId: string,
    taxYear: number,
    siblings: ReadonlyArray<{ messageId: string; draft: ResolvedDraft; before: Map<string, MarkedValue> }>,
    created: ReadonlyMap<string, { id: string; creator: string }>,
    updatedMessages: Map<string, AdvisorChatMessageRecord>,
  ): Promise<void> {
    for (const { messageId, draft, before } of siblings) {
      let action = draft.action
      const row = created.get(this.placeholderKey(draft))
      if (row !== undefined) action = { ...action, instance: row.id }
      for (const [key, previous] of before) {
        const now = (await this.storedBaseline(draft.dataUserId, taxYear, key)) ?? null
        if (now === previous) continue
        const plan = this.writePlan(draft, undefined).find((write) => write.key === key)
        if (plan === undefined || plan.expected !== previous) continue
        if (key === draft.key) action = { ...action, expectedPreviousValue: now }
        else {
          const field = key.slice(key.lastIndexOf('.') + 1)
          action = { ...action, companionExpectedValues: { ...action.companionExpectedValues, [field]: now } }
        }
      }
      if (action === draft.action) continue
      const record = updatedMessages.get(messageId) ?? (await this.advisorRepo.findMessage(messageId, userId))
      if (!record?.meta) continue
      updatedMessages.set(messageId, await this.advisorRepo.updateMessageMeta(messageId, userId, this.replaceActionInMeta(record.meta, action)))
    }
  }

  async undoAction(userId: string, taxYear: number, actionId: string): Promise<AdvisorActionMutationResponseDto> {
    const consent = await this.personalDataConsent.hasConsent(userId)
    return this.transactions.run(async () => {
      const draft = await this.resolveDraft(userId, taxYear, actionId)
      if (draft.action.status !== 'applied') {
        throw new ConflictError('ADVISOR_ACTION_NOT_APPLIED', 'Nur bereits übernommene Vorschläge können rückgängig gemacht werden.')
      }
      // Drafts applied before snapshots existed only remember the main field's previous value.
      const snapshot: readonly StoredUndo[] = draft.action.undoSnapshot ?? [
        { key: draft.key, previousValue: draft.action.previousValue, appliedValue: draft.action.newValue, previousMarking: null },
      ]
      // The order of confirmations is not an undo stack. A main field and a
      // companion can share a value, even across messages of the same batch.
      const history = await this.advisorRepo.listForUserAndYear(userId, taxYear)
      const shared = sharedBatchWrites(draft.action, history)
      // A row the draft created goes with it (ADR-0091); a rental object stays, emptied, as the mask keeps it.
      const removable = draft.action.createdRecord === true && draft.action.screen === 'kind' && draft.action.instance !== null
      if (removable) {
        await this.records.remove(draft.dataUserId, taxYear, draft.action.screen, draft.action.instance!)
      } else {
        // Reverse the actual write order, including any deferred statement.
        for (let i = snapshot.length - 1; i >= 0; i -= 1) {
          const entry = snapshot[i]!
          if (shared.has(entry.key)) {
            const current = await this.confirmationService.readMarkedValue(draft.dataUserId, taxYear, entry.key)
            if (current !== entry.appliedValue) throw staleValueConflict(entry.key, current)
            continue
          }
          await this.confirmationService.restoreByAdvisor(draft.dataUserId, taxYear, entry, { personalDataConsent: consent })
        }
      }

      const { undoSnapshot: _consumed, ...rest } = draft.action
      const undone: StoredDraft = { ...rest, status: 'undone', undoneAt: new Date().toISOString() }
      const updated = await this.updateAlternatives(userId, taxYear, proposal => {
        if (proposal.actionId === actionId) return undone
        if (proposal.status !== 'applied' || !proposal.undoSnapshot || !shared.size) return afterChoiceUndo(proposal, actionId)
        // Pass the pre-batch value and its provenance to the remaining owner.
        // On the last undo it will restore exactly what preceded this batch.
        let changed = false
        const undoSnapshot = proposal.undoSnapshot.map(entry => {
          if (shared.get(entry.key) !== proposal.actionId) return entry
          const original = draft.action.undoSnapshot?.find(e => e.key === entry.key)
          if (!original || original.previousValue === original.appliedValue) return entry
          changed = true
          return original
        })
        return changed ? { ...proposal, undoSnapshot } : proposal
      }, history)
      const updatedMessage = updated.find(m => m.id === draft.messageRecord.id)
      if (!updatedMessage) throw new NotFoundError('ADVISOR_ACTION_NOT_FOUND', 'Dieser Vorschlag ist nicht mehr verfügbar.')
      await this.auditService.append({
        userId,
        action: 'WRITE',
        resource: 'berater_undo',
        source: 'Assistent: SteuerEule',
      })
      // The effect belongs to the confirmation: undone with it, recorded again by a re-apply.
      await this.effects?.forget(userId, actionId)
      return { message: toMessageDto(updatedMessage), action: toPublicAction(undone) }
    })
  }

  async dismissAction(userId: string, taxYear: number, actionId: string): Promise<AdvisorActionMutationResponseDto> {
    return this.transactions.run(async () => {
      const draft = await this.findDraft(userId, taxYear, actionId)
      this.assertActionApplicable(draft.action)

      let nextMeta = draft.messageRecord.meta!
      if (nextMeta.lstbScan && nextMeta.actions) {
        nextMeta = {
          ...nextMeta,
          actions: nextMeta.actions.map((a) => (a.status === 'pending' ? { ...a, status: 'dismissed' as const } : a)),
        }
      } else {
        nextMeta = this.replaceActionInMeta(nextMeta, { ...draft.action, status: 'dismissed' })
      }

      const updatedMessage = await this.advisorRepo.updateMessageMeta(draft.messageRecord.id, userId, nextMeta)
      const dismissedAction = this.findActionInMeta(updatedMessage.meta, actionId) ?? { ...draft.action, status: 'dismissed' as const }
      return {
        message: toMessageDto(updatedMessage),
        action: toPublicAction(dismissedAction),
      }
    })
  }
}
