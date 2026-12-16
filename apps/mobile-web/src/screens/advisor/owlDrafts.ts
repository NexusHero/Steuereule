// Drafts as the owl screen reads them out of the conversation and marks them after a click.
import { afterChoiceUndo, excludeByChoice, PERSON_B_SCREENS, withTwoPathsGroup, type AdvisorActionProposal, type AdvisorChatMessageView } from '@steuereule/core'

export function extractDrafts(
  messages: readonly AdvisorChatMessageView[],
): readonly AdvisorActionProposal[] {
  const latest = new Map<string, AdvisorActionProposal>()
  for (const msg of messages) {
    const candidates: AdvisorActionProposal[] = []
    if (msg.meta?.action) candidates.push(msg.meta.action)
    // Several drafts in one answer (ADR-0066). A scanned certificate keeps its own review flow.
    if (msg.meta?.actions && !msg.meta.lstbScan) candidates.push(...msg.meta.actions)
    if (msg.meta?.twoPaths) {
      // The two paths exclude each other, also in a comparison stored before groups existed (K1).
      const grouped = withTwoPathsGroup(msg.meta.twoPaths)
      candidates.push(grouped.safePath, grouped.maxPath)
    }
    for (const candidate of candidates) {
      latest.set(candidate.actionId, candidate)
    }
  }
  return [...latest.values()]
}

export function extractPendingDrafts(messages: readonly AdvisorChatMessageView[]): readonly AdvisorActionProposal[] {
  return extractDrafts(messages).filter(item => item.status === 'pending')
}

export function extractAppliedDrafts(messages: readonly AdvisorChatMessageView[]): readonly AdvisorActionProposal[] {
  return extractDrafts(messages).filter(item => item.status === 'applied')
}

/** Whether the conversation shows a draft on a mask that exists once per spouse; only then are the owners' names needed. */
export function hasPersonScreenDraft(messages: readonly AdvisorChatMessageView[] | undefined): boolean {
  return (messages ?? []).some((msg) =>
    [msg.meta?.action, ...(msg.meta?.actions ?? []), msg.meta?.twoPaths?.safePath, msg.meta?.twoPaths?.maxPath].some(
      (action) => action !== undefined && (action.person === 'B' || PERSON_B_SCREENS.has(action.screen)),
    ),
  )
}

export function updateActionStatusInMessage(
  msg: AdvisorChatMessageView,
  actionId: string,
  status: AdvisorActionProposal['status'],
  choice?: string,
): AdvisorChatMessageView {
  if (!msg.meta) return msg
  let changed = false
  function update<T extends AdvisorActionProposal>(draft: T): T {
    let next = draft
    if (draft.actionId === actionId) {
      next = choice ? excludeByChoice(draft, [choice]) : { ...draft, status }
    } else if (status === 'undone') {
      next = afterChoiceUndo(draft, actionId)
    }
    if (next !== draft) changed = true
    return next
  }
  const { action, actions, twoPaths } = msg.meta
  const meta = {
    ...msg.meta,
    ...(action && { action: update(action) }),
    ...(actions && { actions: actions.map(update) }),
    ...(twoPaths && { twoPaths: { ...twoPaths, safePath: update(twoPaths.safePath), maxPath: update(twoPaths.maxPath) } }),
  }
  return changed ? { ...msg, meta } : msg
}
