import { Inject, Injectable, Optional } from '@nestjs/common'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from '../../auth/auth.tokens.js'
import { TooManyRequestsError } from '../../common/domain-error.js'
import { AI_RUNTIME_CONFIG_SERVICE, type AiRuntimeConfigService } from '../../llm/ai-runtime-config.service.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import type { ModelCallTier } from '@steuereule/core'
import { ModelCallTiers } from '../../unlock/model-call-tier.js'

/** What a turn may still spend: the day's messages to the owl, the summaries, and the tier of the model call. */
@Injectable()
export class TurnBudget {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(AI_RUNTIME_CONFIG_SERVICE) private readonly runtimeConfig: AiRuntimeConfigService,
    /** Absent in tests that build the turn without it: every call is then a free one (H2-40). */
    @Optional() @Inject(ModelCallTiers) private readonly callTiers?: ModelCallTiers,
    /** The shared counters (ADR-0109 §1); absent in tests: a summary then only checks the message cap. */
    @Optional() @Inject(BETTER_AUTH_BUNDLE) private readonly shared?: Pick<BetterAuthBundle, 'rateLimitStorage'>,
  ) {}

  /** The user's messages to the owl today against the daily cap; throws once it is reached. */
  async remainingToday(userId: string): Promise<{ readonly limit: number; readonly remaining: number }> {
    const { dailyMessageLimit } = await this.runtimeConfig.resolveLimits()
    const startOfDayUtc = new Date()
    startOfDayUtc.setUTCHours(0, 0, 0, 0)
    const todayCount = await this.advisorRepo.countUserMessagesSince(userId, startOfDayUtc)
    if (todayCount >= dailyMessageLimit) throw dailyLimitReached(dailyMessageLimit)
    return { limit: dailyMessageLimit, remaining: dailyMessageLimit - todayCount }
  }

  /**
   * „Jetzt zusammenfassen“ asks the model too (H2-12): it is refused once the day's messages are used up, and
   * each summary takes one of the messages still left today, counted on the shared storage.
   */
  async takeSummaryAllowance(userId: string): Promise<void> {
    const { limit, remaining } = await this.remainingToday(userId)
    if (!this.shared) return
    const day = new Date().toISOString().slice(0, 10)
    const decision = await this.shared.rateLimitStorage.consume(`advisor-summaries:${day}:${userId}`, { window: 24 * 60 * 60, max: remaining })
    if (!decision.allowed) throw dailyLimitReached(limit)
  }

  /** Whether this year is paid: a paid year's turns may use the larger models (H2-40). */
  async callTier(userId: string, taxYear: number): Promise<ModelCallTier> {
    return (await this.callTiers?.tierOf(userId, taxYear)) ?? 'free'
  }
}

function dailyLimitReached(limit: number): TooManyRequestsError {
  return new TooManyRequestsError(
    'ADVISOR_DAILY_LIMIT_EXCEEDED',
    `Du hast dein Tageskontingent von ${limit} Nachrichten an die SteuerEule erreicht. Morgen früh steht dir deine Eule wieder frisch zur Verfügung.`,
  )
}
