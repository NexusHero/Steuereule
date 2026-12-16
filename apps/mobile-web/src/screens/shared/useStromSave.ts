import { useQueryClient } from '@tanstack/react-query'
import type { StromPost } from '@steuereule/core'
import {
  getPrintoutControllerLiveValuesQueryKey,
  getPrintoutControllerCheckQueryKey,
  useInterviewControllerPostAnswer,
  getCapitalControllerGetQueryKey,
  getCockpitControllerGetCockpitSummaryQueryKey,
  getInterviewControllerGetInterviewQueryKey,
  getTaxEstimateControllerGetQueryKey,
  getYearHistoryControllerGetQueryKey,
} from '@steuereule/api-client'
import { triggerSaveErrorHaptic } from './saveFeedback'
import { classifyApiFailure } from '../../net/apiFailure'

/** `failed` carries the error of a 401, 429, 500 … so the page names it (NM-07), not „conflict“. */
export type SaveResult = 'ok' | 'conflict' | 'network' | { readonly kind: 'failed'; readonly error: unknown }

/**
 * Sends a Strom page's answers one after another — each only after the one it follows, as the
 * server admits them — through the same endpoint the catalogues and the owl's interview drafts use.
 */
export function useStromSave(taxYear: number): { readonly save: (posts: readonly StromPost[]) => Promise<SaveResult>; readonly saving: boolean } {
  const queryClient = useQueryClient()
  const postAnswer = useInterviewControllerPostAnswer()

  async function save(posts: readonly StromPost[]): Promise<SaveResult> {
    try {
      for (const post of posts) {
        await postAnswer.mutateAsync({ jahr: taxYear, data: { questionId: post.questionId, value: post.value } })
        // A prefetched depot can still say 'unknown' after the interview has recorded it.
        if (post.questionId === 'kap-depot') {
          await queryClient.invalidateQueries({ queryKey: getCapitalControllerGetQueryKey(taxYear), refetchType: 'all' })
        }
      }
    } catch (error) {
      triggerSaveErrorHaptic()
      const { kind } = classifyApiFailure(error)
      if (kind === 'conflict' || kind === 'validation') {
        await queryClient.invalidateQueries({ queryKey: getInterviewControllerGetInterviewQueryKey(taxYear) })
        return 'conflict'
      }
      return kind === 'offline' ? 'network' : { kind: 'failed', error }
    }
    if (posts.length > 0) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getInterviewControllerGetInterviewQueryKey(taxYear) }),
        queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) }),
        queryClient.invalidateQueries({ queryKey: getYearHistoryControllerGetQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getPrintoutControllerLiveValuesQueryKey(taxYear), refetchType: 'active' }),
        queryClient.invalidateQueries({ queryKey: getPrintoutControllerCheckQueryKey(taxYear) }),
        queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) }),
      ])
    }
    return 'ok'
  }

  return { save, saving: postAnswer.isPending }
}
