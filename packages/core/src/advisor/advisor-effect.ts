// The euro effect of the fallback's drafts from the app's own estimate (K3): the chat names the
// figure the cockpit would show after „Übernehmen“, and none while the estimate cannot say.
import type { AdvisorActionProposal, AdvisorMessageMeta } from './advisor-types'
import type { AdvisorPreviewEffect, AdvisorPreviewTarget } from './ki-port'

export type AdvisorEffectPreview = (target: AdvisorPreviewTarget) => Promise<AdvisorPreviewEffect>

const UNAVAILABLE: AdvisorPreviewEffect = { kind: 'not-computable', hint: 'Die Wirkung lässt sich gerade nicht berechnen.' }

/** One draft with the estimate's before/after/delta, or marked open with the estimate's reason. */
async function withPreviewedEffect<T extends AdvisorActionProposal>(draft: T, preview: AdvisorEffectPreview, onConflict: (hint: string) => void): Promise<T | undefined> {
  let effect: AdvisorPreviewEffect
  try {
    effect = await preview({
      screen: draft.screen,
      instance: draft.instance,
      ...(draft.person ? { person: draft.person } : {}),
      values: [...Object.entries(draft.companionFields ?? {}), [draft.field, draft.newValue]],
    })
  } catch {
    effect = UNAVAILABLE
  }
  if (effect.kind === 'conflict') {
    onConflict(effect.hint)
    return undefined
  }
  const { effectHint: _previousHint, ...rest } = draft
  if (effect.kind === 'computed') {
    return { ...rest, beforeRefundEur: effect.beforeRefundEur, afterRefundEur: effect.afterRefundEur, deltaEur: effect.deltaEur, effect: 'computed' } as T
  }
  return { ...rest, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, effect: 'not-computable', effectHint: effect.hint } as T
}

type RuleTurn = { readonly replyText: string; readonly meta: AdvisorMessageMeta }

/**
 * Every draft of a fallback answer with its effect from the estimate. Without a preview (no
 * database behind the engine) the drafts keep what the rules gave them.
 * Conflicts preclude a write. Ask for clarification instead of promising a draft.
 */
export async function previewRuleTurn(turn: RuleTurn, preview: AdvisorEffectPreview | undefined): Promise<RuleTurn> {
  const { meta } = turn
  if (!preview) return turn
  const conflicts = new Set<string>()
  const check = <T extends AdvisorActionProposal>(draft: T) => withPreviewedEffect(draft, preview, hint => conflicts.add(hint))
  const action = meta.action && await check(meta.action)
  const actions = meta.actions && (await Promise.all(meta.actions.map(check))).filter(a => a !== undefined)
  const safePath = meta.twoPaths && await check(meta.twoPaths.safePath)
  const maxPath = meta.twoPaths && await check(meta.twoPaths.maxPath)
  return {
    replyText: conflicts.size ? [...conflicts].join(' ') : turn.replyText,
    meta: {
      ...meta,
      ...(meta.action ? { action } : {}),
      ...(meta.actions ? { actions } : {}),
      ...(meta.twoPaths ? { twoPaths: safePath && maxPath ? { ...meta.twoPaths, safePath, maxPath } : undefined } : {}),
    },
  }
}

export async function withPreviewedEffects(meta: AdvisorMessageMeta, preview: AdvisorEffectPreview | undefined): Promise<AdvisorMessageMeta> {
  return (await previewRuleTurn({ replyText: '', meta }, preview)).meta
}
