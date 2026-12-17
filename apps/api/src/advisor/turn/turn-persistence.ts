import { readMeta, type StoredDraft } from '../../common/draft-money.js'
import { Inject, Injectable, Logger } from '@nestjs/common'
import {
  applyInterviewChanges,
  type AdvisorMessageMeta,
  type AdvisorNoteChange,
  type AdvisorPlanStep,
  type AdvisorThoughtStep,
  type AdvisorTurnTimings,
  type AdvisorTurnUsage,
} from '@steuereule/core'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../../common/transaction-runner.js'
import { InvalidInputError } from '../../common/domain-error.js'
import { OwlModeService } from '../../owl-mode/owl-mode.service.js'
import { ADVISOR_REPOSITORY, type AdvisorChatMessageRecord, type AdvisorMessageUsage, type AdvisorRepository, type FinishAdvisorMessageInput } from '../advisor.repository.js'
import { AdvisorDrafts } from '../advisor-drafts.js'
import { AdvisorProjectNotes } from '../advisor-project-notes.js'
import type { PreparedAdvisorTurn } from '../advisor-shared.js'
import type { SendAdvisorMessageDto } from '../dto/advisor-message.dto.js'

/** The logger name the turn's lines have always carried. */
const TURN_LOGGER = 'AdvisorTurn'

/**
 * The state of one running answer and its one way to end: `finish` writes the final message, its usage
 * record and the log line, and marks the turn finished so nothing ends it twice.
 */
export class TurnRecorder {
  text = ''
  reasoning = ''
  steps: readonly AdvisorThoughtStep[] = []
  /** The last `plan_steps` list of this turn, taken from the stream so every engine is covered. */
  turnPlan: readonly AdvisorPlanStep[] | null = null
  firstTokenMs: number | null = null
  finished = false

  constructor(
    private readonly advisorRepo: AdvisorRepository,
    private readonly logger: Logger,
    private readonly userId: string,
    private readonly turn: PreparedAdvisorTurn,
    readonly startedAt: number,
  ) {}

  /** The first token arrived now, unless one came before. */
  markFirstToken(): void {
    this.firstTokenMs ??= Date.now() - this.startedAt
  }

  async finish(status: FinishAdvisorMessageInput['status'], content: string, meta: AdvisorMessageMeta, usage?: AdvisorTurnUsage, timings?: AdvisorTurnTimings): Promise<AdvisorChatMessageRecord> {
    this.finished = true
    const { runId, assistantMessageId, dto } = this.turn
    const fullMeta: AdvisorMessageMeta = { ...meta, ...(this.steps.length > 0 ? { thoughtSteps: this.steps } : {}) }
    const usageRecord: AdvisorMessageUsage = {
      ...usage,
      ...timings,
      traceId: runId,
      firstTokenMs: this.firstTokenMs,
      durationMs: Date.now() - this.startedAt,
      // Which model answered and how deep: what the cost factors of the model picker are measured from (ADR-0096).
      ...(meta.engine?.provider ? { provider: meta.engine.provider } : {}),
      ...(meta.engine?.model ? { model: meta.engine.model } : {}),
      depth: dto.depth ?? 'gruendlich',
    }
    const record = await this.advisorRepo.finishMessage(assistantMessageId, this.userId, {
      content,
      meta: Object.keys(fullMeta).length > 0 ? readMeta(fullMeta) : null,
      status,
      reasoning: this.reasoning.length > 0 ? this.reasoning : null,
      usage: usageRecord,
    })
    // A finished answer waits to be read until the user has the conversation open (again). A stopped or
    // failed one is no answer to come back for.
    if (status === 'complete') await this.advisorRepo.updateConversation(this.turn.conversationId, this.userId, { answeredAt: new Date() })
    const engineLogFields = () => {
      return {
        engine: meta.engine?.mode ?? null,
        provider: meta.engine?.provider ?? null,
        model: meta.engine?.model ?? null,
        topicVerdict: meta.engine?.topic?.verdict ?? null,
        topicCategory: meta.engine?.topic && 'category' in meta.engine.topic ? meta.engine.topic.category : null,
        topicUnavailable: meta.engine?.topic && 'reason' in meta.engine.topic ? meta.engine.topic.reason : null,
      }
    }
    this.logger.log(
      JSON.stringify({
        msg: 'advisor_turn',
        traceId: runId,
        status,
        ...engineLogFields(),
        firstTokenMs: this.firstTokenMs,
        durationMs: usageRecord.durationMs,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        cachedInputTokens: usage?.cachedInputTokens ?? null,
        cacheWriteInputTokens: usage?.cacheWriteInputTokens ?? null,
        prepMs: timings?.prepMs ?? null,
        guardMs: timings?.guardMs ?? null,
        roundMs: timings?.roundMs ?? null,
        toolMs: timings?.toolMs ?? null,
      }),
    )
    return record
  }
}

/** What a turn writes besides its two messages: the owl mode, a replaced turn, notes, the interview and Turbo. */
@Injectable()
export class TurnPersistence {
  private readonly logger = new Logger(TURN_LOGGER)

  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(OwlModeService) private readonly owlModeService: OwlModeService,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Inject(AdvisorDrafts) private readonly drafts: AdvisorDrafts,
    @Inject(AdvisorProjectNotes) private readonly notes: AdvisorProjectNotes,
  ) {}

  /** The recorder of one answer, started now. */
  recorder(userId: string, turn: PreparedAdvisorTurn): TurnRecorder {
    return new TurnRecorder(this.advisorRepo, this.logger, userId, turn, Date.now())
  }

  /** Chatting with the owl turns the owl mode on. */
  async ensureOwlModeOn(userId: string): Promise<void> {
    const setting = await this.owlModeService.getSetting(userId)
    if (!setting.enabled) await this.owlModeService.setSetting(userId, true)
  }

  /**
   * Regenerate / edit-and-resend (#451 slice 1b): the latest user message and everything after it
   * leave the chat. Proposals still pending there are dismissed so they can never be applied;
   * applied ones stay applied (their undo still works from the cockpit history).
   */
  async replaceLatestTurn(userId: string, conversationId: string, userMessageId: string): Promise<void> {
    const visible = (await this.advisorRepo.listForConversation(conversationId, userId)).filter((m) => !m.meta?.replaced)
    const lastUserIndex = visible.map((m) => m.role).lastIndexOf('user')
    if (lastUserIndex === -1 || visible[lastUserIndex]!.id !== userMessageId) {
      throw new InvalidInputError('ADVISOR_REPLACE_NOT_LATEST', 'Nur die letzte Frage lässt sich neu stellen oder bearbeiten.')
    }
    const dismiss = <A extends StoredDraft>(a: A): A => (a.status === 'pending' ? { ...a, status: 'dismissed' } : a)
    await this.transactions.run(async () => {
      for (const record of visible.slice(lastUserIndex)) {
        const meta = record.meta ?? {}
        await this.advisorRepo.updateMessageMeta(record.id, userId, {
          ...meta,
          ...(meta.action ? { action: dismiss(meta.action) } : {}),
          ...(meta.actions ? { actions: meta.actions.map(dismiss) } : {}),
          ...(meta.twoPaths ? { twoPaths: { ...meta.twoPaths, safePath: dismiss(meta.twoPaths.safePath), maxPath: dismiss(meta.twoPaths.maxPath) } } : {}),
          replaced: true,
        })
      }
    })
  }

  /** The note changes and interview changes the model proposed, applied; returns the note changes as made. */
  async applyModelChanges(userId: string, taxYear: number, meta: AdvisorMessageMeta): Promise<readonly AdvisorNoteChange[]> {
    const noteChanges = await this.notes.applyNoteChanges(userId, taxYear, meta.noteChanges)
    if (meta.interviewChanges && meta.interviewChanges.length > 0) {
      await this.advisorRepo.saveInterview(userId, taxYear, applyInterviewChanges(await this.advisorRepo.findInterview(userId, taxYear), meta.interviewChanges))
    }
    return noteChanges
  }

  /**
   * Turbo mode: the owl applies what it prepared in this answer. The answer is already saved and
   * complete, so a failed apply only leaves the drafts to the user.
   */
  async applyTurbo(userId: string, taxYear: number, runId: string, dto: SendAdvisorMessageDto, assistant: AdvisorChatMessageRecord): Promise<AdvisorChatMessageRecord | null> {
    if (!dto.turbo) return null
    return this.drafts.applyPendingOf(userId, taxYear, assistant).catch((error: unknown) => {
      this.logger.warn(`turbo apply for ${runId} failed: ${error instanceof Error ? error.name : 'unknown'}`)
      return null
    })
  }
}
