import { previewRuleTurn } from '@steuereule/core/advisor-effect'
import { safeModelFailure } from '../common/error-report.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Logger } from '@nestjs/common'
import {
  advisorContextUsage,
  buildAdvisorHistory,
  carriedPlan,
  evaluateAdvisorTurn,
  mentionsOtherPerson,
  foldThoughtEvent,
  draftCountNote,
  heldDraftsNote,
  holdUnaskedOverwrites,
  isOfferedChoice,
  latestPlan,
  openPlanNote,
  preparedDraftsSentence,
  unchangedDraftsNote,
  withoutInternalNames,
  metaWithoutInternalNames,
  type AdvisorEngineInfo,
  type AdvisorEnginePort,
  type AdvisorMessageMeta,
  type AdvisorModelFailure,
  type AdvisorPlanMeta,
  type AdvisorStreamEvent,
  type AdvisorTurnRequest,
  type AdvisorTurnResult,
  type CaseDigest,
} from '@steuereule/core'
import { newActionId } from '../common/action-id.js'
import { ConflictError, DomainError, InvalidInputError, UnavailableError } from '../common/domain-error.js'
import { ADVISOR_ENGINE } from '../ki/advisor-engine.token.js'
import { ModelConnectionService } from '../llm/model-connection.service.js'
import { ADVISOR_REPOSITORY, type AdvisorChatMessageRecord, type AdvisorRepository } from './advisor.repository.js'
import { AdvisorCaseDigest } from './advisor-case-digest.js'
import { AdvisorConversations } from './advisor-conversations.js'
import { AdvisorDrafts } from './advisor-drafts.js'
import { AdvisorOpening, openingStream } from './advisor-opening.js'
import { draftsTakenOver, printoutFollowUp } from './advisor-printout-plan.js'
import { ANSWERING_WINDOW_MS, TURN_FAILED_MESSAGE, pendingSwissEmployment, historySources, liveMessages, parseChatModel, titleFrom, streamMessageView, toMessageDto, toPublicAction, toPublicMeta, type PreparedAdvisorTurn } from './advisor-shared.js'
import type { SendAdvisorMessageDto, SendAdvisorMessageResponseDto } from './dto/advisor-message.dto.js'
import { TurnBudget } from './turn/turn-budget.js'
import { TurnContextBuilder } from './turn/turn-context-builder.js'
import { TurnInputMasking } from './turn/turn-input-masking.js'
import { TurnPersistence, type TurnRecorder } from './turn/turn-persistence.js'

const DETERMINISTIC_ENGINE: AdvisorEngineInfo = { mode: 'deterministic_fallback', provider: 'deterministic' }

/**
 * One turn of the owl: prepared while it can still fail as plain HTTP, then run to one of its final
 * states, with the usage record written when it ends. The budget, the masking, the model's context and
 * the writes are parts of their own (advisor/turn/); this class orchestrates them.
 */
type TurnOutput = Exclude<AdvisorStreamEvent, { event: 'done' }> | { event: 'done'; data: SendAdvisorMessageResponseDto }

@Injectable()
export class AdvisorTurn {
  private readonly logger = new Logger('AdvisorTurn')

  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(AdvisorConversations) private readonly conversations: AdvisorConversations,
    @Inject(AdvisorOpening) private readonly opening: AdvisorOpening,
    @Inject(AdvisorDrafts) private readonly drafts: AdvisorDrafts,
    /** Null only where the fixed rules answer alone; AdvisorModule always binds a model engine. */
    @Inject(ADVISOR_ENGINE) private readonly advisorEngine: AdvisorEnginePort | null,
    @Inject(ModelConnectionService) private readonly modelConnection: ModelConnectionService,
    @Inject(TurnBudget) private readonly budget: TurnBudget,
    @Inject(TurnInputMasking) private readonly masking: TurnInputMasking,
    @Inject(TurnContextBuilder) private readonly context: TurnContextBuilder,
    @Inject(TurnPersistence) private readonly persistence: TurnPersistence,
  ) {}

  /**
   * „Jetzt zusammenfassen“ asks the model too (H2-12): it is refused once the day's messages are used up, and
   * each summary takes one of the messages still left today, counted on the shared storage.
   */
  async takeSummaryAllowance(userId: string): Promise<void> {
    await this.budget.takeSummaryAllowance(userId)
  }

  async sendMessage(
    userId: string,
    taxYear: number,
    dto: SendAdvisorMessageDto,
  ): Promise<SendAdvisorMessageResponseDto> {
    let finalResponse: SendAdvisorMessageResponseDto | null = null
    const turn = await this.prepareTurn(userId, taxYear, dto)
    for await (const event of this.runTurn(userId, taxYear, turn)) {
      if (event.event === 'error') throw new UnavailableError(event.data.code, event.data.message)
      if (event.event === 'done') {
        finalResponse = event.data
      }
    }
    if (!finalResponse) {
      throw new InvalidInputError('ADVISOR_EMPTY_TURN', 'Der Berater-Assistent konnte keine Antwort erzeugen.')
    }
    return finalResponse
  }

  /**
   * Everything that can still fail as plain HTTP (quota) and everything the turn needs up front.
   * Both messages exist afterwards: the question, and the answer as `streaming` (#476).
   */
  async prepareTurn(userId: string, taxYear: number, dto: SendAdvisorMessageDto): Promise<PreparedAdvisorTurn> {
    await this.budget.remainingToday(userId)
    // Ensure Eulen-Modus is enabled when user actively chats with the Eule
    await this.persistence.ensureOwlModeOn(userId)

    const isOpening = dto.quickAction === 'opening'
    const { consent, knownNames, spouseNames, scrubbedUserText, maskedPersonalData, masked } = await this.masking.mask(userId, taxYear, dto.message, isOpening)
    const conversation = await this.conversations.conversationFor(userId, taxYear, dto.conversationId)
    // Conversations answer side by side (#503), but one conversation has one answer at a time:
    // two would write into the same history in an order nobody chose.
    if ((await this.advisorRepo.answeringConversationIds(userId, new Date(Date.now() - ANSWERING_WINDOW_MS))).includes(conversation.id)) {
      throw new ConflictError('ADVISOR_CONVERSATION_BUSY', 'In diesem Gespräch schreibt die Eule gerade schon an einer Antwort. Warte kurz oder stoppe sie.')
    }
    if (dto.replaceFromMessageId !== undefined) {
      await this.persistence.replaceLatestTurn(userId, conversation.id, dto.replaceFromMessageId)
    }
    // The model sees this conversation only; what the conversations share is the return itself.
    const conversationRecords = await this.advisorRepo.listForConversation(conversation.id, userId)
    const priorRecords = liveMessages(conversation, conversationRecords)
    // Read over the whole conversation: a plan made before the history was summarised is still open.
    const previousPlan = latestPlan(conversationRecords.filter((record) => !record.meta?.replaced))
    const opening = isOpening ? await this.prepareOpening(userId, taxYear, priorRecords.length) : undefined
    const lastAnswer = priorRecords.filter((record) => record.role === 'assistant').at(-1)
    const fromApp = isOpening || isOfferedChoice(dto.message, lastAnswer?.meta)
    const sources = historySources(priorRecords, [...knownNames], [...spouseNames], consent)
    // A full context is summarised before the answer, once the stream is open (see executeTurn).
    const needsSummary = advisorContextUsage(sources, conversation.summary).level === 'full'
    await this.advisorRepo.updateConversation(conversation.id, userId, {
      lastUsedAt: new Date(),
      // The first question names the conversation; an opening names it after what it is.
      ...(conversation.title === null ? { title: isOpening ? `Einschätzung ${taxYear}` : titleFrom(scrubbedUserText) } : {}),
    })
    const history = buildAdvisorHistory(sources, { summary: conversation.summary })

    const runId = randomUUID()
    const userMessage = await this.advisorRepo.createMessage({
      userId,
      taxYear,
      conversationId: conversation.id,
      role: 'user',
      // Stored and shown as the user wrote it (encrypted at rest); the model reads the history masked again
      // on every read while the consent is missing (`historySources`). Real-data run: „[MANDANT]“ in the user's own text.
      content: isOpening ? scrubbedUserText : dto.message.trim(),
      meta: opening ? { opening: opening.marker } : masked.length > 0 ? { masked: [...masked] } : null,
    })
    const assistantMessage = await this.advisorRepo.createMessage({
      userId,
      taxYear,
      conversationId: conversation.id,
      role: 'assistant',
      content: '',
      meta: null,
      status: 'streaming',
      runId,
    })

    // Whether the owl's last drafts were just taken over, and which printout gaps it asked then (ADR-0091, Nachtrag).
    const previousAnswer = lastAnswer ? { draftsApplied: draftsTakenOver(lastAnswer.meta), ...(lastAnswer.meta?.printoutGapsAsked ? { printoutGapsAsked: lastAnswer.meta.printoutGapsAsked } : {}) } : undefined
    const chatChoice = parseChatModel(conversation.chatModel)
    return { runId, userMessage, assistantMessageId: assistantMessage.id, scrubbedUserText, history, dto, pendingSwissEmployment: pendingSwissEmployment(lastAnswer?.meta), conversationId: conversation.id, ...(chatChoice ? { chatChoice } : {}), needsSummary, fromApp, personalDataConsent: consent, maskedPersonalData, ...(previousAnswer ? { previousAnswer } : {}), ...(previousPlan ? { previousPlan } : {}), ...(opening ? { opening } : {}) }
  }

  /** An opening needs something to talk about and an empty conversation. */
  private async prepareOpening(userId: string, taxYear: number, priorMessages: number): Promise<NonNullable<PreparedAdvisorTurn['opening']>> {
    if (priorMessages > 0) throw new InvalidInputError('ADVISOR_OPENING_NOT_EMPTY', 'Die Eule eröffnet nur ein neues, leeres Gespräch.')
    const context = await this.opening.context(userId, taxYear)
    if (context.stage === 'empty') throw new InvalidInputError('ADVISOR_OPENING_NOTHING_KNOWN', 'Für dieses Steuerjahr ist noch nichts erfasst. Beginne mit dem Interview.')
    return { marker: { fingerprint: context.fingerprint, stage: context.stage }, context }
  }

  async *streamMessage(
    userId: string,
    taxYear: number,
    dto: SendAdvisorMessageDto,
    signal?: AbortSignal,
  ): AsyncIterable<AdvisorStreamEvent> {
    // The quota is checked before the stream opens, so a 429 still reaches the client as plain HTTP.
    const turn = await this.prepareTurn(userId, taxYear, dto)
    yield* this.executeTurn(userId, taxYear, turn, signal)
  }

  /**
   * Runs a prepared turn to one of its final states. Whatever happens (stop, timeout, a thrown
   * error, a consumer that walks away), the answer never stays `streaming`.
   */
  async *executeTurn(
    userId: string,
    taxYear: number,
    turn: PreparedAdvisorTurn,
    signal?: AbortSignal,
  ): AsyncIterable<AdvisorStreamEvent> {
    for await (const event of this.runTurn(userId, taxYear, turn, signal)) {
      if (event.event !== 'done') {
        yield event
        continue
      }
      const { userMessage, assistantMessage, mode } = event.data
      yield { event: 'done', data: { userMessage: streamMessageView(userMessage), assistantMessage: streamMessageView(assistantMessage), mode } }
    }
  }

  private async *runTurn(userId: string, taxYear: number, turn: PreparedAdvisorTurn, signal?: AbortSignal): AsyncIterable<TurnOutput> {
    const rec = this.persistence.recorder(userId, turn)
    try {
      yield { event: 'start', data: { runId: turn.runId, userMessage: streamMessageView(toMessageDto(turn.userMessage)), assistantMessageId: turn.assistantMessageId } }

      let history = turn.history
      if (turn.needsSummary) {
        const status: AdvisorStreamEvent = { event: 'status', data: { text: 'Die Eule fasst den älteren Verlauf zusammen …' } }
        rec.steps = foldThoughtEvent(rec.steps, status)
        yield status
        history = await this.conversations.summarizeForTurn(userId, taxYear, turn, signal)
      }

      // Build PII-free CaseDigest & stream Zero-Write advisor turn via LangGraph engine (with deterministic fallback)
      const digest = await this.caseDigest.buildCaseDigest(userId, taxYear)
      if (!this.advisorEngine) {
        yield* this.rulesTurn(userId, taxYear, turn, rec, digest)
        return
      }
      yield* this.modelTurn(this.advisorEngine, userId, taxYear, turn, rec, digest, history, signal)
    } catch (error) {
      if (rec.finished) throw error
      // The client only hears "broke off"; operations need the reason, without any message content.
      if (!signal?.aborted) {
        const failure = safeModelFailure(error)
        this.logger.error(`advisor turn ${turn.runId} failed (${error instanceof DomainError ? error.code : 'ADVISOR_TURN_FAILED'}, ${failure.name})`, failure.stack)
      }
      await rec.finish(signal?.aborted ? 'aborted' : 'failed', rec.text, {})
      yield {
        event: 'error',
        data:
          error instanceof DomainError
            ? { code: error.code, message: error.message }
            : { code: 'ADVISOR_TURN_FAILED', message: TURN_FAILED_MESSAGE },
      }
    } finally {
      // The consumer stopped reading (connection gone, loop left): nothing may stay `streaming`.
      if (!rec.finished) await rec.finish('aborted', rec.text, {}).catch(() => {})
    }
  }

  /** Without a model engine the fixed rules answer: their drafts, the printout follow-up, the consent card. */
  private async *rulesTurn(userId: string, taxYear: number, turn: PreparedAdvisorTurn, rec: TurnRecorder, digest: CaseDigest): AsyncIterable<TurnOutput> {
    const { scrubbedUserText, dto } = turn
    const rules = evaluateAdvisorTurn({
      household: mentionsOtherPerson(scrubbedUserText) ? await this.caseDigest.advisorHousehold(userId, taxYear) : undefined,
      message: scrubbedUserText,
      activeScreen: dto.activeScreen,
      digest,
      actionIdFactory: newActionId,
    })

    // The rules' drafts name the effect the real estimate computes, or none (K3).
    const allowed = await this.drafts.editableTargets(userId, taxYear, rules.meta)
    const fallback = await previewRuleTurn({ ...rules, meta: allowed.meta }, this.caseDigest.previewEffectFor(userId, taxYear))
    const enrichedMeta = await this.drafts.enrichDraftsWithRawBaseline(userId, taxYear, fallback.meta)
    await this.drafts.supersedePendingDraftsForSameTargets(userId, taxYear, this.drafts.collectPendingTargetKeys(enrichedMeta))

    const status: AdvisorStreamEvent = { event: 'status', data: { text: 'Eule prüft deine Akte & Paragraphen …' } }
    rec.steps = foldThoughtEvent(rec.steps, status)
    yield status
    rec.firstTokenMs = Date.now() - rec.startedAt
    const rulesFollowUp = turn.opening
      ? { text: '', meta: {} }
      : printoutFollowUp({
          plan: digest.furtherFacts?.printoutPlan,
          message: scrubbedUserText,
          reply: fallback.replyText,
          meta: enrichedMeta,
          records: await this.caseDigest.loadRecordHandles(userId, taxYear),
          previous: turn.previousAnswer,
          subjectLabels: await this.context.childLabels(userId, taxYear, turn.personalDataConsent === true),
        })
    const replyText = fallback.replyText + allowed.hint + rulesFollowUp.text
    yield { event: 'token', data: { text: replyText } }
    if (enrichedMeta.choices && enrichedMeta.choices.length > 0) {
      yield { event: 'choices', data: { choices: enrichedMeta.choices } }
    }
    if (enrichedMeta.action) {
      yield { event: 'action', data: toPublicAction(enrichedMeta.action) }
    }
    if (enrichedMeta.twoPaths) {
      yield { event: 'twoPaths', data: toPublicMeta({ twoPaths: enrichedMeta.twoPaths }).twoPaths! }
    }
    const rulesOfferConsent = await this.context.offersConsentCard(userId, taxYear, turn, replyText, false)
    const assistant = await rec.finish('complete', replyText, { ...enrichedMeta, ...rulesFollowUp.meta, ...(rulesOfferConsent ? { personalDataConsentRequest: true as const } : {}), engine: DETERMINISTIC_ENGINE })
    yield doneWith(turn, (await this.persistence.applyTurbo(userId, taxYear, turn.runId, dto, assistant)) ?? assistant, 'deterministic_fallback')
  }

  /** The model engine's stream, passed on with every draft enriched, until the engine's verdict ends it. */
  private async *modelTurn(
    engine: AdvisorEnginePort,
    userId: string,
    taxYear: number,
    turn: PreparedAdvisorTurn,
    rec: TurnRecorder,
    digest: CaseDigest,
    history: PreparedAdvisorTurn['history'],
    signal: AbortSignal | undefined,
  ): AsyncIterable<TurnOutput> {
    const request = await this.context.request(userId, taxYear, turn, digest, history, signal)
    const prepMs = Date.now() - rec.startedAt
    const events = turn.opening ? openingStream(engine, request, await this.opening.brief(userId, taxYear, turn.opening.context)) : engine.streamTurn(request)
    for await (const ev of events) {
      if (ev.event === 'token') {
        rec.markFirstToken()
        rec.text += ev.data.text
      } else if (ev.event === 'reasoning') {
        rec.reasoning += ev.data.text
      } else {
        if (ev.event === 'plan') rec.turnPlan = ev.data.steps
        rec.steps = foldThoughtEvent(rec.steps, ev)
      }

      if (ev.event === 'action') {
        if ((await this.drafts.editableTargets(userId, taxYear, { action: ev.data })).hint) continue
        const enriched = await this.drafts.enrichSingleDraft(userId, taxYear, ev.data)
        // A recorded value the user did not ask to change is not shown as a draft (ADR-0082).
        if (holdUnaskedOverwrites([enriched], turn.scrubbedUserText).kept.length === 0) continue
        yield { event: 'action', data: toPublicAction(enriched) }
        continue
      }

      if (ev.event === 'twoPaths') {
        if ((await this.drafts.editableTargets(userId, taxYear, { twoPaths: ev.data })).hint) continue
        const [safePath, maxPath] = await Promise.all([
          this.drafts.enrichSingleDraft(userId, taxYear, ev.data.safePath),
          this.drafts.enrichSingleDraft(userId, taxYear, ev.data.maxPath),
        ])
        yield {
          event: 'twoPaths',
          data: {
            ...ev.data,
            safePath: toPublicAction(safePath),
            maxPath: toPublicAction({ ...maxPath, evidenceHint: ev.data.maxPath.evidenceHint }),
          },
        }
        continue
      }

      if (ev.event === 'error') {
        this.modelConnection.recordTurn(ev.data.failure ?? null)
        // Half an answer is kept for the record, but never as if it were complete.
        await rec.finish('failed', rec.text, ev.data.failure ? { modelFailure: ev.data.failure } : {})
        yield ev
        return
      }

      if (ev.event === 'done') {
        yield* this.completeModelTurn(userId, taxYear, turn, rec, digest, request, ev.data as AdvisorTurnResult, prepMs)
        return
      }

      yield ev
    }

    // The engine ended without a verdict: a stop keeps the partial text, anything else is a failure.
    if (signal?.aborted) {
      const assistant = await rec.finish('aborted', rec.text, {})
      yield doneWith(turn, assistant, 'langgraph')
      return
    }
    await rec.finish('failed', rec.text, {})
    yield { event: 'error', data: { code: 'ADVISOR_TURN_FAILED', message: TURN_FAILED_MESSAGE } }
  }

  /** The engine's verdict: drafts guarded and stored, notes applied, the app's follow-ups added, the answer finished. */
  private async *completeModelTurn(
    userId: string,
    taxYear: number,
    turn: PreparedAdvisorTurn,
    rec: TurnRecorder,
    digest: CaseDigest,
    request: AdvisorTurnRequest,
    turnResult: AdvisorTurnResult,
    prepMs: number,
  ): AsyncIterable<TurnOutput> {
    const { scrubbedUserText, dto } = turn
    // What the model did this turn is the best news about the connection there is.
    if (turnResult.mode === 'langgraph' || turnResult.meta.modelFailure) this.modelConnection.recordTurn(turnResult.primaryFailure ?? turnResult.meta.modelFailure ?? null)
    // The workbench shows the model's draft labels, reasons and plan steps as written: cleaned like the reply.
    const allowed = await this.drafts.editableTargets(userId, taxYear, turnResult.meta)
    const { meta: enrichedMeta, reply: guardedReply, note: heldNote } = guardModelDrafts(
      metaWithoutInternalNames(await this.drafts.enrichDraftsWithRawBaseline(userId, taxYear, allowed.meta)),
      scrubbedUserText,
      turnResult.replyText,
    )
    await this.drafts.supersedePendingDraftsForSameTargets(userId, taxYear, this.drafts.collectPendingTargetKeys(enrichedMeta))

    const engine: AdvisorEngineInfo = {
      mode: turnResult.mode,
      ...(turnResult.provider !== undefined ? { provider: turnResult.provider } : {}),
      ...(turnResult.model !== undefined ? { model: turnResult.model } : {}),
      // Counted per user and day from here, as verdict and category only, never the text (ADR-0069).
      ...(turnResult.topic !== undefined ? { topic: turnResult.topic } : {}),
    }
    if (rec.reasoning.length === 0 && turnResult.reasoning) rec.reasoning = turnResult.reasoning
    const noteChanges = await this.persistence.applyModelChanges(userId, taxYear, enrichedMeta)
    const { noteChanges: _asProposed, interviewChanges: _stored, ...metaWithoutNotes } = enrichedMeta
    // What still blocks the printout, asked by the app when the model left it out (ADR-0091, Nachtrag).
    const gapFollowUp = turn.opening
      ? { text: '', meta: {} }
      : printoutFollowUp({
          plan: digest.furtherFacts?.printoutPlan,
          message: scrubbedUserText,
          reply: turnResult.replyText,
          meta: enrichedMeta,
          records: request.records,
          previous: turn.previousAnswer,
          subjectLabels: await this.context.childLabels(userId, taxYear, turn.personalDataConsent === true),
        })
    // The consent card is the app's decision, not the model's (ADR-0091): see `needsPersonalDataConsentOffer`.
    const { personalDataConsentRequest: askedByOwl, ...metaWithoutConsent } = metaWithoutNotes
    const offerConsent = await this.context.offersConsentCard(userId, taxYear, turn, turnResult.replyText, askedByOwl === true, request)
    // Open steps survive the answer, and the user hears of them even when the model forgot to say so.
    const plan = carriedPlan(rec.turnPlan, turn.previousPlan ?? null)
    const planMeta: AdvisorPlanMeta = plan ? { plan } : {}
    const planNote = turnResult.mode === 'langgraph' && !turn.opening ? openPlanNote(plan, turnResult.replyText) : ''
    // Field ids and tool names never reach the user, whatever the model wrote.
    const answerText = (withoutInternalNames(guardedReply) + heldNote + allowed.hint + gapFollowUp.text).trim()
    // The open-steps line is the app's, not an answer: with nothing else to show, the turn failed (like any empty reply).
    if (answerText.length === 0 && !turn.opening && !showsSomething(metaWithoutConsent, gapFollowUp.meta, offerConsent, noteChanges.length)) {
      this.modelConnection.recordTurn(EMPTY_ANSWER_FAILURE)
      await rec.finish('failed', '', { modelFailure: EMPTY_ANSWER_FAILURE })
      yield { event: 'error', data: { code: 'ADVISOR_TURN_FAILED', message: TURN_FAILED_MESSAGE, failure: EMPTY_ANSWER_FAILURE } }
      return
    }
    const assistant = await rec.finish(
      'complete',
      (answerText + planNote).trim(),
      {
        ...metaWithoutConsent,
        ...gapFollowUp.meta,
        ...planMeta,
        ...(noteChanges.length > 0 ? { noteChanges } : {}),
        ...(turn.opening ? { opening: turn.opening.marker } : {}),
        ...(offerConsent ? { personalDataConsentRequest: true as const } : {}),
        engine,
      },
      turnResult.usage,
      turnResult.timings ? { ...turnResult.timings, prepMs } : undefined,
    )
    // An opening prepares no drafts, so there is nothing for Turbo to apply.
    const turbo = turn.opening ? null : await this.persistence.applyTurbo(userId, taxYear, turn.runId, dto, assistant)
    yield doneWith(turn, turbo ?? assistant, turnResult.mode)
  }
}

/** The final event of a turn: both messages as the API returns them. */
function doneWith(turn: PreparedAdvisorTurn, assistant: AdvisorChatMessageRecord, mode: SendAdvisorMessageResponseDto['mode']): TurnOutput {
  return {
    event: 'done',
    data: {
      userMessage: toMessageDto(turn.userMessage),
      assistantMessage: toMessageDto(assistant),
      mode,
    } satisfies SendAdvisorMessageResponseDto,
  }
}

const EMPTY_ANSWER_FAILURE: AdvisorModelFailure = { reason: 'unknown', detail: 'empty answer' }

/** Whether the answer carries anything the user can see besides its text: a card, a choice, a question round, a note or the consent card. */
function showsSomething(meta: AdvisorMessageMeta, followUpMeta: AdvisorMessageMeta, offerConsent: boolean, noteChangeCount: number): boolean {
  const all = { ...meta, ...followUpMeta }
  return (
    offerConsent ||
    noteChangeCount > 0 ||
    all.action !== undefined ||
    (all.actions?.length ?? 0) > 0 ||
    all.twoPaths !== undefined ||
    (all.choices?.length ?? 0) > 0 ||
    all.questionRound !== undefined ||
    (all.situationSuggestions?.length ?? 0) > 0 ||
    all.personalDataConsentRequest === true
  )
}

/**
 * The model's drafts without the ones that would change a recorded value the user did not ask about, or
 * write the value already there; the answer then says what was left as it was (ADR-0082).
 */
function guardModelDrafts(meta: AdvisorMessageMeta, userText: string, replyText: string): { meta: AdvisorMessageMeta; reply: string; note: string } {
  const drafts = [...(meta.action ? [meta.action] : []), ...(meta.actions ?? [])]
  // Two paths are one card with two drafts; a text that counts them as two is right.
  const alternatives = meta.twoPaths ? 2 : 0
  if (drafts.length === 0) return { meta, reply: replyText, note: draftCountNote(replyText, alternatives) }
  const { kept, held, unchanged } = holdUnaskedOverwrites(drafts.map((d) => (d.person === 'B' ? { ...d, label: `${d.label} (Person B)` } : d)), userText)
  const keep = new Set(kept.map((d) => d.actionId))
  const { action, actions, ...rest } = meta
  // The engine's stock sentence counted every draft; it is written again for the ones that are shown.
  const stock = replyText === preparedDraftsSentence(drafts.map((d) => d.label))
  const reply = stock && kept.length < drafts.length ? preparedDraftsSentence(drafts.filter((d) => keep.has(d.actionId)).map((d) => d.label)) : replyText
  return {
    meta: {
      ...rest,
      ...(action && keep.has(action.actionId) ? { action } : {}),
      ...(actions ? { actions: actions.filter((a) => keep.has(a.actionId)) } : {}),
    },
    reply,
    // What was left out is named, and a text that announces more drafts than there are is corrected by the app.
    note: heldDraftsNote(held) + unchangedDraftsNote(unchanged) + draftCountNote(reply, kept.length + alternatives),
  }
}
