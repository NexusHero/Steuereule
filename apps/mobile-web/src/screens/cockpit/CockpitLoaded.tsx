import { useState } from 'react'
import { filingObligation } from '@steuereule/core'
import { CockpitReview } from './CockpitReview'
import { CapitalEstimateForYear } from '../shared/CapitalEstimateNotice'
import { useYearNotices } from './useYearNotices'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { type TaxEstimateDto, useConfirmationControllerGet, type CockpitSummaryDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { SubmissionMarker } from './SubmissionMarker'
import { isRunningTaxYear } from '../../config/taxYear'
import { tileById } from '../shared/tiles'
import { makeStyles } from './CockpitScreen.styles'
import { CockpitTask } from './CockpitTask'
import { ProgressLine, YearNotices } from './CockpitHeader'
import { EuleBannerNotice } from './CockpitNotices'
import { DirectIncome, renderAssetIncome, GatedHero, NumericHero } from './CockpitHero'
import { MasterDataBadge } from './MasterDataBadge'
import { Refund, RefundHeadline } from './CockpitRefund'
import { CockpitWorkArea, SecondaryActions } from './CockpitWorkArea'
import { estimateMissingItems } from './cockpitFormat'
import { CockpitNoticeStack } from './CockpitNoticeStack'
import type { CockpitEmptyProps } from './cockpitTypes'

export interface CockpitLoadedProps extends CockpitEmptyProps {
  readonly summary: CockpitSummaryDto
  readonly onOpenConfirmation?: () => void
}

interface ResultProps extends CockpitLoadedProps {
  estimate: TaxEstimateDto | null
  estimateQuery: { isFetching: boolean; data: unknown; isError: boolean; error: unknown }
  joined: boolean
}

export function CockpitLoaded(props: ResultProps) {
  const { summary, year, onOpenConfirmation, next, tileFacts, onOpenInterview, onOpenAssessment, onOpenCapital, onOpenRental, onOpenKinder, onOpenPrintout, onOpenOfficialForm, progress, bp } = props
  const confirmation = useConfirmation(year, summary.status, onOpenConfirmation, props.isSignedIn)
  const { deadlineAnswers, deadlineFacts, assessed, filed: filedInHistory, wageTaxAllowance } = useYearNotices(year, props.isSignedIn, props.answers)
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t, bp)
  const { openItems, status } = summary
  const hasOpenItems = openItems > 0
  const [review, showReview] = useState('home')
  const focused = !!tileFacts && props.isSignedIn && review !== 'home'
  const { estimate, estimateQuery, joined } = props
  // UX review H1: as soon as there is a range, the refund is the headline and the income the detail.
  const refundFirst = estimate?.kind === 'spanne'

  const filed = summary.submission != null || filedInHistory
  const marker = submissionMarker(props, filedInHistory)

  const income = renderIncome()
  function renderIncome() {
    const assetIncome = props.isSignedIn && status.kind === 'bestimmt' && status.value === 0
      ? tileFacts ? renderAssetIncome(tileFacts, tr, styles) : <DirectIncome year={year} />
      : null
    return assetIncome ?? (
      <>
        {refundFirst && status.kind !== 'gated' ? null : <Text style={styles.heroLabel}>{tr('cockpit.hero.label')}</Text>}
        {status.kind === 'gated' ? (
          <GatedHero status={status} />
        ) : (
          <NumericHero status={status} compact={refundFirst} byPerson={summary.byPerson} partnerName={props.partnerName} />
        )}
      </>
    )
  }

  const field = props.lastQuestionId
  const saved = field && props.answers && Object.hasOwn(props.answers, field)
    ? tr(`bestaetigung.fragen.${field}`, { defaultValue: '' }) || tr(`katalog.questions.${field}`, { defaultValue: '' })
    : ''
  const priority = !filed && !isRunningTaxYear(year) && deadlineAnswers && filingObligation(deadlineAnswers, deadlineFacts) === 'pflicht'
  const notices = <YearNotices filed={filed} showFiledMarker={!summary.submission} assessed={assessed === true} year={year} answers={deadlineAnswers} facts={deadlineFacts} />
  function renderNextSteps() {
    return (
      <>
        {filed && props.masterData ? (
          <Button variant="ghost" onPress={props.masterData.onPress} testID="cockpit-stammdaten">
            {tr('cockpit.filedDetails')}
          </Button>
        ) : null}
        {filed ? null : next ? (
          <CockpitTask next={next} />
        ) : hasOpenItems && tileFacts === null ? (
          <Button onPress={onOpenInterview} style={styles.cta} testID="cockpit-interview">
            {tr('cockpit.answerQuestions')}
          </Button>
        ) : null}
        {!filed && props.filedViaElster ? (
          <Text style={styles.elsterHint} testID="cockpit-elster-hinweis">
            {tr('cockpit.elsterHinweis')}
          </Text>
        ) : null}
      </>
    )
  }

  function renderEstimate() {
    return (
      <View style={styles.hero}>
        {refundFirst ? <View style={styles.heroTop}>
          <View style={styles.heroTopFigure}>{income}</View>
          {!filed && props.masterData ? <MasterDataBadge masterData={props.masterData} /> : null}
        </View> : null}
        {/* One count of what is left: the progress line has it once the steps are known, this line before that. */}
        {hasOpenItems && progress === null ? <Text style={styles.openItems}>{tr('cockpit.hero.openItems', { count: openItems })}</Text> : null}
        {refundFirst && tileFacts?.capital?.kapitalertraege?.kind === 'erfasst' ? <CapitalEstimateForYear year={year} style={styles.openItems} /> : null}
        {estimate?.kind === 'offen' && estimate.missing?.includes('veranlagungsart') && props.masterData ? (
          <Button variant="ghost" onPress={props.masterData.onPress} testID="cockpit-veranlagungsart">{tr('verlauf.wahlOffen')}</Button>
        ) : null}
        <Refund
          estimate={estimate}
          query={props.isSignedIn ? estimateQuery : null}
          hideRange={refundFirst}
          tileFacts={tileFacts}
          partnerName={props.partnerName}
          onOpenMissing={(target) => {
            if (target.kind === 'partner') props.onOpenPartner?.(target.area, props.partnerName)
            else {
              // A correction may already have an answer even before the interview supplies tile facts.
              // CatalogScreen resumes unanswered steps and reopens the amount on a completed entry.
              const tile = tileById(target.tile)
              props.onOpenTile(tile, tile.route.screen === 'Catalog')
            }
          }}
        />
      </View>
    )
  }

  function renderDetails() {
    return (
      <>
        {renderEstimate()}
        {!priority ? notices : null}
        {!filed && progress && progress.done < progress.total ? <ProgressLine progress={progress} /> : null}
        {!filed && saved ? <Text style={styles.openItems}>{tr('cockpit.lastInterview', { field: saved })}</Text> : null}
        <CockpitNoticeStack
          wageTaxAllowance={wageTaxAllowance}
          {...props}
          confirmation={confirmation}
          checkPaidAmount={!filed && props.answers?.['vorauszahlungen-betrag'] !== undefined}
          invitePrepayments={!filed && (estimate?.prepayments ?? 0) > 0}
        />
        <CockpitWorkArea {...props} alreadyFiled={filed} hasPositiveRefund={estimate?.kind === 'spanne' && (estimate.result?.from ?? 0) > 0} estimateMissing={estimateMissingItems(estimate)} />
        <SecondaryActions
          tileFacts={tileFacts}
          onOpenAssessment={onOpenAssessment}
          onOpenOfficialForm={onOpenOfficialForm}
          onOpenCapital={onOpenCapital}
          onOpenRental={onOpenRental}
          onOpenKinder={onOpenKinder}
          onOpenPrintout={filed ? undefined : onOpenPrintout}
          kinderTestID="cockpit-kinder"
        />
        {/* After printing: the year is marked as filed, so the Verlauf shows it waiting for its Bescheid (ADR-0098). */}
        {!summary.submission ? marker : null}
      </>
    )
  }

  return (
    <>
      {summary.submission ? marker : null}
      {refundFirst ? <RefundHeadline compact={focused} joined={joined} year={year} estimate={estimate} /> : <View style={styles.heroTop}>
        <View style={styles.heroTopFigure}>{income}</View>
        {!filed && props.masterData ? <MasterDataBadge masterData={props.masterData} /> : null}
      </View>}
      {!focused && <EuleBannerNotice />}
      {priority && !focused ? notices : null}
      {tileFacts && props.isSignedIn ? <CockpitReview view={review} show={showReview} page={props} links={confirmation.links} linkStatus={confirmation.linkStatus} retryLinks={confirmation.retryLinks} estimate={estimate} facts={tileFacts} filed={filed}>{renderNextSteps()}</CockpitReview> : renderNextSteps()}
      {!focused && renderDetails()}
    </>
  )
}

function submissionMarker({ isSignedIn, onOpenPrintout, year, summary }: CockpitLoadedProps, filedInHistory: boolean) {
  if (!isSignedIn || !onOpenPrintout || isRunningTaxYear(year)) return null
  return <SubmissionMarker key={year} filedInHistory={filedInHistory} year={year} submission={summary.submission ?? null} />
}

function useConfirmation(year: number, status: CockpitSummaryDto['status'], onOpenConfirmation: CockpitLoadedProps['onOpenConfirmation'], enabled: boolean) {
  const query = useConfirmationControllerGet(year, { query: { enabled } })
  const confirmation = enabled ? query.data?.data : undefined
  return { linkStatus: query.status, retryLinks: () => void query.refetch(), links: confirmation?.receiptLinks ?? [], annexes: confirmation?.annexes ?? null, taskCount: confirmation?.tasks?.length ?? 0, status, ...(onOpenConfirmation ? { onOpen: onOpenConfirmation } : {}) }
}
