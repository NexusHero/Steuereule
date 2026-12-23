import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { AdvisorActionProposal, Screen } from '@steuereule/core'
import {
  advisorControllerApplyAction,
  advisorControllerApplyBatch,
  advisorControllerPreviewBatch,
  type ApiError,
  advisorControllerUndoAction,
  getAdvisorControllerGetSessionQueryKey,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { apiErrorStatus, invalidateTaxYear, isApiError } from '@steuereule/api-client'
import { apiErrorText } from '../../chat/apiErrorText'
import { advisorFailureText } from '../../chat/advisorFailureText'
import type { CockpitBannerState, CopilotMode, OwlViewMode, StaleConflictState, TileProvenanceKind } from '../../chat/CopilotBridge.types'
import { acknowledgedValuesFor, bestProvenance, extractStaleConflicts, provenanceAfterApply } from './CopilotBridgeHelpers'

// Account-level conflicts arrive before the field comparison. Read the draft preview
// without writing. Only the user's acknowledgement can submit the observed revision.
async function draftConflict(error: ApiError, year: number, actionIds: string[], fallback: string): Promise<StaleConflictState> {
  const revision = error.code === 'ADVISOR_CASE_CHANGED' ? error.headers.get('x-case-revision') : null
  let conflicts = extractStaleConflicts(error.body)
  if (revision) {
    try {
      await advisorControllerPreviewBatch(year, { drafts: actionIds.map(actionId => ({ actionId })) })
    } catch (previewError) {
      if (isApiError(previewError) && previewError.code === 'ADVISOR_ACTION_STALE_CONFLICT') {
        conflicts = extractStaleConflicts(previewError.body)
      }
    }
  }
  return { actionIds, message: apiErrorText(error.body) ?? fallback, conflicts, ...(revision ? { revision } : {}) }
}

export interface UseCopilotBridgeActionsInput {
  readonly taxYear: number
  readonly isAuthenticated: boolean
  readonly onModeChange: (next: CopilotMode) => void
  readonly setOwlViewMode: (next: OwlViewMode) => void
  /** Errors outside an answer belong to the conversation that is open. */
  readonly setOpenChatError: (update: string | null) => void
  readonly receiptLinkedActionIds: ReadonlySet<string>
}

/** Applying and undoing the owl's drafts, the stale-value conflict, provenance of tiles and the cockpit banner. */
export function useCopilotBridgeActions({ taxYear, isAuthenticated, onModeChange, setOwlViewMode, setOpenChatError, receiptLinkedActionIds }: UseCopilotBridgeActionsInput) {
  const queryClient = useQueryClient()
  const { t: tr } = useTranslation(APP_NS)
  const [batchApplying, setBatchApplying] = useState(false)
  const [staleConflict, setStaleConflict] = useState<StaleConflictState | null>(null)
  const [provenanceByScreen, setProvenanceByScreen] = useState<Readonly<Partial<Record<Screen, TileProvenanceKind>>>>({})
  const [cockpitBanner, setCockpitBanner] = useState<CockpitBannerState | null>(null)

  const recordAppliedActions = useCallback(
    (actions: readonly AdvisorActionProposal[]) => {
      if (actions.length === 0) return
      setProvenanceByScreen((prev) => provenanceAfterApply(prev, actions, receiptLinkedActionIds))
    },
    [receiptLinkedActionIds],
  )

  const applyAllPending = useCallback(
    async (
      drafts: readonly AdvisorActionProposal[],
      options?: { readonly acknowledgedConflict?: StaleConflictState | undefined; /** Stay in the owl instead of jumping to the cockpit. */ readonly stay?: boolean | undefined },
    ): Promise<boolean> => {
      if (!isAuthenticated || drafts.length === 0) return false
      setBatchApplying(true)
      setStaleConflict(null)
      setOpenChatError(null)
      try {
        const revision = options?.acknowledgedConflict?.revision
        const res = await advisorControllerApplyBatch(taxYear, {
          drafts: drafts.map((d) => {
            const acknowledgedCurrentValues = acknowledgedValuesFor(d.actionId, options?.acknowledgedConflict)
            return acknowledgedCurrentValues ? { actionId: d.actionId, acknowledgedCurrentValues } : { actionId: d.actionId }
          }),
        }, ...(revision ? [{ headers: { 'x-case-revision': revision } }] : []))

        const applied = res.data.actions as unknown as readonly AdvisorActionProposal[]
        recordAppliedActions(applied)
        const screens = [...new Set(applied.map((a) => a.screen))]
        // Independent simulations cannot be added to predict their joint effect.
        const single = applied.length === 1 ? applied[0] : undefined
        const lastDeltaEur = single && single.effect !== 'not-computable' ? single.deltaEur : null
        setCockpitBanner({
          taxYear,
          appliedCount: applied.length,
          screens,
          lastDeltaEur,
          timestamp: Date.now(),
        })
        await invalidateTaxYear(queryClient, taxYear)
        setOwlViewMode({ kind: 'stage' })
        // From the owl's workbench the user stays in the conversation; the cockpit shows the result when they go there.
        if (!options?.stay) onModeChange('cockpit')
        return true
      } catch (error) {
        if (apiErrorStatus(error) === 409 && isApiError(error)) {
          setStaleConflict(await draftConflict(error, taxYear, drafts.map((d) => d.actionId), tr('advisor.chat.conflictBatch')))
          await queryClient.invalidateQueries({ queryKey: getAdvisorControllerGetSessionQueryKey(taxYear) })
          return false
        }
        // NR-06: never "Übernahme fehlgeschlagen (HTTP 500)" or "Failed to fetch".
        setOpenChatError(advisorFailureText(error, tr))
        return false
      } finally {
        setBatchApplying(false)
      }
    },
    [isAuthenticated, onModeChange, queryClient, recordAppliedActions, taxYear, tr],
  )

  const [applyFailure, setApplyFailure] = useState<{ readonly actionId: string; readonly message: string } | null>(null)
  const applySingleAction = useCallback(
    async (actionId: string, revision?: string | null): Promise<boolean> => {
      if (!isAuthenticated) return false
      setApplyFailure(null)
      setStaleConflict(null)
      setOpenChatError(null)
      try {
        const res = await advisorControllerApplyAction(taxYear, actionId,
          ...(revision ? [{ headers: { 'x-case-revision': revision } }] : []))
        const action = res.data.action as unknown as AdvisorActionProposal
        recordAppliedActions([action])
        await invalidateTaxYear(queryClient, taxYear)
        return true
      } catch (error) {
        if (apiErrorStatus(error) === 409 && isApiError(error)) {
          setStaleConflict(await draftConflict(error, taxYear, [actionId], tr('advisor.chat.conflictSingle')))
          return false
        }
        // A draft that cannot be written must say so; a button that does nothing is the worst answer.
        const reason = advisorFailureText(error, tr, { server: tr('advisor.chat.applyFailed'), unknown: tr('advisor.chat.applyFailed') })
        setApplyFailure({ actionId, message: reason })
        setOpenChatError(reason)
        return false
      }
    },
    [isAuthenticated, queryClient, recordAppliedActions, taxYear, tr],
  )

  const undoSingleAction = useCallback(
    async (actionId: string): Promise<boolean> => {
      if (!isAuthenticated) return false
      try {
        await advisorControllerUndoAction(taxYear, actionId)
        await invalidateTaxYear(queryClient, taxYear)
        return true
      } catch (error) {
        // A manual edit after the apply wins over the undo (409); tell the user instead of failing silently.
        setOpenChatError(advisorFailureText(error, tr))
        return false
      }
    },
    [isAuthenticated, queryClient, taxYear, tr],
  )

  const bestTileProvenance = useCallback(
    (screens: readonly Screen[]): TileProvenanceKind | null => bestProvenance(provenanceByScreen, screens),
    [provenanceByScreen],
  )

  return {
    batchApplying,
    staleConflict,
    setStaleConflict,
    applyAllPending,
    applySingleAction,
    applyFailure,
    undoSingleAction,
    provenanceByScreen,
    bestTileProvenance,
    cockpitBanner: cockpitBanner?.taxYear === taxYear ? cockpitBanner : null,
    setCockpitBanner,
  }
}
