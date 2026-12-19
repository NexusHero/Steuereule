import { useState } from 'react'
import type { TFunction } from 'i18next'
import { hapticSelection, type Breakpoint } from '@steuereule/ui'
import { isDeferredTopic, type Answers } from '@steuereule/core'
import {
  useCockpitControllerGetCockpitSummary,
  useInterviewControllerGetInterview,
  useLinkControllerGet,
  useMasterDataControllerRead,
  type CockpitSummaryDto,
} from '@steuereule/api-client'
import type { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { pathFromAnswers } from '../funnel/KontoWandScreen'
import { usePlausibility } from '../plausibility/usePlausibility'
import { tileRevisitFlag, useCockpitTileFacts } from './CockpitTiles'
import { useSelfEmploymentCapability } from '../../config/useSelfEmployment'
import { derivePersonas } from '../shared/personas'
import { nextStep, type TileDefinition } from '../shared/tiles'
import { nextOpenStep, stromProgress } from '../shared/stromPlan'
import { stromStepTitle } from '../shared/stromTitles'
import { rememberOpenedArea } from './effectMemory'
import type { CockpitEmptyProps, CockpitScreenProps, MasterDataLink, Next, PlausibilityFindings, PullToRefresh } from './cockpitTypes'

/** What the Cockpit shows: still loading, a failed summary, no summary yet, or the loaded year. */
export type CockpitView =
  | { readonly kind: 'pending' }
  | { readonly kind: 'error'; readonly error: unknown; readonly onRetry: () => void }
  | { readonly kind: 'empty'; readonly shared: CockpitEmptyProps }
  | {
      readonly kind: 'loaded'
      readonly shared: CockpitEmptyProps
      readonly summary: CockpitSummaryDto
      readonly onOpenConfirmation?: () => void
    }

/** The Cockpit's reads and everything derived from them; the screen only picks the view. */
export function useCockpit(
  {
    taxYear = runningTaxYear(),
    isSignedIn = true,
    sessionPending = false,
    onOpenInterview = () => {},
    onOpenAssessment = () => {},
    onOpenPrepayments,
    onOpenYearPreview,
    onOpenCapital = () => {},
    onOpenRental = () => {},
    onOpenKinder,
    onOpenOwl,
    onOpenReceipts,
    onOpenPrintout,
    onOpenOfficialForm,
    onOpenSubmission,
    onOpenElsterHelp,
    onOpenConfirmation,
    onContinuePath,
    onOpenTile,
    onOpenPartner,
    onYearChange,
    onOpenMasterData,
    onOpenStrom,
  }: CockpitScreenProps,
  bp: Breakpoint,
  tr: TFunction<typeof APP_NS>,
): CockpitView {
  const [year, setYearInternal] = useState(taxYear)
  const setYear = (fresh: number) => {
    if (fresh !== year) void hapticSelection()
    setYearInternal(fresh)
    onYearChange?.(fresh)
  }
  const query = useCockpitControllerGetCockpitSummary(year)
  const selfEmployment = useSelfEmploymentCapability()
  const [pulling, setPulling] = useState(false)
  const facts = useFilingFacts(year, isSignedIn)
  const { interviewQuery, masterDataValue, answers, path } = facts
  const { isJointMarried, partnerName, tileFacts, maritalConflict } = useHouseholdTiles(year, isSignedIn, facts, tr)
  const plausibility = usePlausibility(year, { enabled: isSignedIn })
  const findings: PlausibilityFindings =
    plausibility.status === 'ready'
      ? { conflicts: plausibility.conflicts, notices: plausibility.notices }
      : { conflicts: [], notices: [] }

  if (query.isPending) {
    return { kind: 'pending' }
  }
  if (query.isError) {
    return { kind: 'error', error: query.error, onRetry: () => void query.refetch() }
  }
  // WEB-45, NC-06: without the answers the cockpit cannot tell which areas exist or what is done; a failed
  // interview read is a failed cockpit, never a cockpit „wie neu“ whose next step points into a finished area.
  if (interviewQuery.isError) {
    return { kind: 'error', error: interviewQuery.error, onRetry: () => void interviewQuery.refetch() }
  }
  const summary = query.data.data
  const refresh: PullToRefresh = {
    pulling,
    onPull: () => {
      setPulling(true)
      void query.refetch().finally(() => setPulling(false))
    },
  }
  const isRefreshing = query.isFetching && !pulling
  const masterDataProgress = () => {
    // The print check can also require profile details outside the master-data form.
    const formCount = masterDataValue?.missing?.length ?? null
    const printCount = plausibility.missingForPrintout
    const needsPrintReview = onOpenSubmission !== undefined && printCount !== null && printCount > (formCount ?? 0)
    const missingCount = needsPrintReview ? printCount : formCount
    const remaining = missingCount ?? 0
    const link: MasterDataLink | null =
      // Stays reachable once complete: it is also the way back to the Veranlagungsart and the partner.
      onOpenMasterData === undefined
        ? null
        : {
            label: remaining > 0 ? tr('cockpit.stammdatenErgaenzen', { anzahl: remaining }) : tr('cockpit.stammdatenAnsehen'),
            onPress: needsPrintReview && formCount === 0 ? () => onOpenSubmission(year) : onOpenMasterData,
            missingCount,
            forPrint: needsPrintReview,
            requiredCount: needsPrintReview ? null : masterDataValue?.requiredCount ?? null,
          }
    return { masterData: link, missingDetails: remaining }
  }
  const { masterData, missingDetails } = masterDataProgress()
  const openTile = (tile: TileDefinition, revisit: boolean) => {
    // The next change of the estimate is attributed to this area (UX review H1, Wirkungszeile).
    rememberOpenedArea(year, tile.id)
    onOpenTile?.(tile, revisit)
  }
  const filedViaElster = summary?.filingPath === 'elster-ausfuellhilfe' && onOpenElsterHelp !== undefined
  const submissionHandler = !isSignedIn ? undefined : filedViaElster ? onOpenElsterHelp : (onOpenSubmission ?? onOpenPrintout)
  const nextTask = (): Next | null => {
    const step = tileFacts !== null ? nextStep(tileFacts) : null
    const stromStep = tileFacts !== null && onOpenStrom !== undefined ? nextOpenStep(answers, tileFacts, selfEmployment.options) : null
    if (onOpenStrom && tileFacts) {
      if (!stromStep) return null
      const details = masterData && missingDetails > 0 ? { label: masterData.label, onPress: masterData.onPress } : null
      if (stromStep.kind === 'fertig') return details ?? { label: tr('cockpit.abgabe.titel'), onPress: () => submissionHandler?.(year) }
      const task = { label: stromStepTitle(stromStep, tr, partnerName), onPress: () => onOpenStrom(stromStep) }
      return details && stromStep.kind === 'thema' && isDeferredTopic(stromStep.id, answers) ? { ...details, deferred: task } : task
    }
    return (
      tileFacts !== null && step !== null
        ? step.kind === 'unknown'
          ? null
          : step.kind === 'tile'
          ? {
              label: tr(step.tile.titleKey),
              onPress: () => openTile(step.tile, tileRevisitFlag(step.tile, tileFacts.answers)),
            }
          : {
              label: tr('cockpit.abgabe.titel'),
              onPress: () => submissionHandler?.(year),
            }
        : path !== null && onContinuePath && !sessionPending
          ? { label: tr('cockpit.weiterMitDeinemWeg', { pfad: tr(`funnel.kontoWand.pfad.${path}`) }), onPress: () => onContinuePath(path) }
          : null
    )
  }
  const next = nextTask()

  const progress = maritalConflict ? null : stromProgress(answers, tileFacts, selfEmployment.options)

  const sharedCockpitProps = (): CockpitEmptyProps => {
    return {
      progress,
      ...(onOpenOwl ? { onOpenOwl } : {}),
      ...(onOpenReceipts ? { onOpenReceipts } : {}),
      year,
      onYearChange: setYear,
      refresh,
      isRefreshing,
      next,
      tileFacts,
      isSignedIn,
      isJointMarried,
      maritalConflict,
      partnerName,
      findings,
      filedViaElster,
      onOpenTile: openTile,
      ...(onOpenPartner ? { onOpenPartner } : {}),
      ...(submissionHandler ? { onOpenSubmission: () => submissionHandler(year), onOpenPrintout: () => submissionHandler(year) } : {}),
      masterData,
      onOpenInterview,
      onOpenAssessment,
      ...(onOpenPrepayments ? { onOpenPrepayments: () => onOpenPrepayments(year) } : {}),
      ...(onOpenYearPreview ? { onOpenYearPreview: () => onOpenYearPreview(year) } : {}),
      onOpenCapital,
      onOpenRental,
      ...(onOpenKinder ? { onOpenKinder } : {}),
      ...(onOpenOfficialForm ? { onOpenOfficialForm: () => onOpenOfficialForm(year) } : {}),
      lastQuestionId: interviewQuery.data?.data.lastQuestionId,
      answers: interviewQuery.isPending ? null : answers,
      bp,
    }
  }
  const shared = sharedCockpitProps()

  if (summary === null) return { kind: 'empty', shared }
  return {
    kind: 'loaded',
    shared,
    summary,
    ...(onOpenConfirmation ? { onOpenConfirmation: () => onOpenConfirmation(year) } : {}),
  }
}

function useFilingFacts(year: number, isSignedIn: boolean) {
  const interviewQuery = useInterviewControllerGetInterview(year)
  const masterDataQuery = useMasterDataControllerRead({ query: { enabled: isSignedIn } })
  // Disabled queries may still hold the previous account's cached result.
  const masterDataValue = isSignedIn ? masterDataQuery.data?.data ?? null : null
  const interview = interviewQuery.data?.data ?? null
  const answers = (interview?.answers ?? {}) as Answers
  const path = interview?.nextStep.kind === 'done' ? pathFromAnswers(interview.answers) : null
  return { interviewQuery, masterDataValue, answers, path }
}

function useHouseholdTiles(year: number, isSignedIn: boolean, facts: ReturnType<typeof useFilingFacts>, tr: TFunction<typeof APP_NS>) {
  const { answers, masterDataValue, path } = facts
  const personas = derivePersonas(answers, masterDataValue)
  const linkQuery = useLinkControllerGet(year, { query: { enabled: isSignedIn && path !== null && personas.has('verheiratet') } })
  const linkData = linkQuery.data?.data ?? null
  const isJointMarried = personas.has('verheiratet') && linkData?.filingType === 'zusammen' && !linkData.personBHasOwnAccount
  const partnerName = linkData?.personB?.firstName?.trim() || tr('cockpit.bereich.partnerFallback')
  const tileFacts = useCockpitTileFacts(year, isSignedIn, path, answers, masterDataValue)
  // A joint filing choice belongs to one year. A household date is global and may be later.
  const singleAndJoint = isSignedIn && answers.familienstand === 'Ledig' && linkData?.filingType === 'zusammen'
  const marriedByYearEnd = masterDataValue?.familienstand === 'verheiratet' &&
    (!masterDataValue.familienstandSeit || masterDataValue.familienstandSeit <= `${year}-12-31`)
  const maritalConflict: CockpitEmptyProps['maritalConflict'] = singleAndJoint
    ? (marriedByYearEnd ? 'confirm-married' : 'review')
    : undefined
  return { isJointMarried, partnerName, tileFacts, maritalConflict }
}
