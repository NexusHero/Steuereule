import { previewRuleTurn } from '@steuereule/core/advisor-effect'
import { readMeta, type StoredMeta } from '../../common/draft-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { type AdvisorEngineInfo, type AdvisorMessageMeta } from '@steuereule/core'
import type { AdvisorChatMessageDto } from '../../common/dto/advisor-chat-message.dto.js'
import { checkPiiFree } from '../../ki/ki.adapter.js'
import { OwlModeService } from '../../owl-mode/owl-mode.service.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'
import { AdvisorDrafts } from '../advisor-drafts.js'
import { toMessageDto } from '../advisor-shared.js'

export interface PublishOptions {
  /** The message text under the drafts. */
  readonly content: string
  readonly engine: AdvisorEngineInfo
  /** Replace the digest's approximated effects with the app's own estimate (receipts, other documents). */
  readonly estimateEffects: boolean
  /** Check the enriched meta for personal data before it is stored (scans and other documents). */
  readonly checkPii: boolean
}

/** The one way a document's drafts become an owl message (Zero-Write): the steps every staging shares. */
@Injectable()
export class StagedMessageWriter {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(OwlModeService) private readonly owlModeService: OwlModeService,
    @Inject(AdvisorDrafts) private readonly drafts: AdvisorDrafts,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
  ) {}

  /** A document read for the owl turns the owl mode on. */
  async ensureOwlModeOn(userId: string): Promise<void> {
    const setting = await this.owlModeService.getSetting(userId)
    if (!setting.enabled) await this.owlModeService.setSetting(userId, true)
  }

  /**
   * Enriches the drafts with their raw baseline (and, with `estimateEffects`, the estimate's before and
   * after), supersedes pending drafts on the same targets and stores the message.
   */
  async publish(userId: string, taxYear: number, meta: AdvisorMessageMeta, options: PublishOptions): Promise<{ meta: StoredMeta; message: AdvisorChatMessageDto }> {
    const raw = await this.drafts.enrichDraftsWithRawBaseline(userId, taxYear, meta)
    // The digest's approximation knows neither Person B nor the prepayments: a card read „-28.467 € → -28.467 €“
    // while the estimate stood at -4 € (real-data run). Without an estimate behind the service the approximation stays.
    const { meta: enriched, replyText } = await previewRuleTurn({ replyText: options.content, meta: raw },
      options.estimateEffects ? this.caseDigest.previewEffectFor(userId, taxYear) : undefined)
    if (options.checkPii) checkPiiFree(enriched)
    await this.drafts.supersedePendingDraftsForSameTargets(userId, taxYear, this.drafts.collectPendingTargetKeys(enriched))
    const stored = readMeta({ ...enriched, engine: options.engine })
    const message = await this.advisorRepo.createMessage({ userId, taxYear, role: 'assistant', content: replyText, meta: stored })
    return { meta: stored, message: toMessageDto(message) }
  }
}
