import type { StoredDraft } from '../common/draft-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { isNewRecordId, provenanceKey, todayIso, type MarkedValue } from '@steuereule/core'
import { OWL_EFFECT_REPOSITORY, type OwlEffectRecord, type OwlEffectRepository } from '../owl-effect/owl-effect.repository.js'
import { AdvisorEffectPreviewer } from './advisor-effect-previewer.js'
import type { ConfirmedDraftEffects } from './confirmed-draft-effects.js'

/**
 * Computes the effect of a confirmed draft itself, with the preview the draft's card used (`previewEffectFor`),
 * and never takes a value from the client (ADR-0120). A draft whose effect the estimate cannot name stores nothing.
 */
@Injectable()
export class OwlEffectRecorder implements ConfirmedDraftEffects {
  constructor(
    @Inject(OWL_EFFECT_REPOSITORY) private readonly repository: OwlEffectRepository,
    /** The preview of the draft's card; it depends on neither the digest nor the drafts, which hold this recorder. */
    @Inject(AdvisorEffectPreviewer) private readonly previewer: AdvisorEffectPreviewer,
  ) {}

  async preview(userId: string, taxYear: number, drafts: readonly StoredDraft[]): Promise<readonly OwlEffectRecord[]> {
    const previewEffect = this.previewer.previewEffectRangeFor(userId, taxYear)
    if (previewEffect === undefined) return []
    const day = todayIso()
    const records: OwlEffectRecord[] = []
    // One after the other: a preview writes and rolls back inside a transaction of its own.
    for (const draft of drafts) {
      // A row the draft would create does not exist yet, so there is nothing to preview.
      if (isNewRecordId(draft.instance)) continue
      // The values the card's preview writes: the companions first, the field last.
      const target = { screen: draft.screen, instance: draft.instance, ...(draft.person ? { person: draft.person } : {}), values: [...Object.entries(draft.companionFields ?? {}), [draft.field, draft.newValue]] as [string, NonNullable<MarkedValue>][] }
      const effect = await previewEffect(target)
      if (effect.kind === 'computed') {
        records.push({ userId, taxYear, actionId: draft.actionId, fieldKey: provenanceKey(draft.screen, draft.field, draft.instance ?? undefined), effectFromCent: effect.from, effectToCent: effect.to, confirmedOn: day })
      }
    }
    return records
  }

  async forget(userId: string, actionId: string): Promise<void> {
    await this.repository.removeForAction(userId, actionId)
  }

  async record(effects: readonly OwlEffectRecord[]): Promise<void> {
    if (effects.length > 0) await this.repository.append(effects)
  }
}
