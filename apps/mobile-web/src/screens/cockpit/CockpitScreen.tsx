import { useTaxEstimateControllerGet } from '@steuereule/api-client'
import { defaultTaxYear } from '../../config/taxYear'
import { MaritalConflict } from './MaritalConflict'
import { canPreview } from '../shared/guestPreview'
import { useState } from 'react'
import { HorizonFrame } from './HorizonFrame'
import { RefundHeadline } from './CockpitRefund'
import { ScrollView } from 'react-native'
import { GuestEstimate } from './GuestEstimate'
import { Appbar } from './CockpitHeader'
import { makeStyles } from './CockpitScreen.styles'
import { useTranslation } from 'react-i18next'
import { useBreakpoint, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { LoadingState, ErrorState } from '../shared/ScreenState'
import { CockpitEmpty } from './CockpitEmpty'
import { CockpitLoaded } from './CockpitLoaded'
import { MoreTopicsProvider } from './moreTopics'
import { useCockpit } from './useCockpit'
import type { CockpitScreenProps } from './cockpitTypes'

export type { CockpitScreenProps } from './cockpitTypes'

export function CockpitScreen(props: CockpitScreenProps) {
  const bp = useBreakpoint()
  const theme = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const view = useCockpit(props, bp, tr)
  const { estimate, joined, estimateQuery } = useCockpitEstimate(view, props)
  const [detail, setDetail] = useState({ year: 0, id: 'home' })
  const failureMessage = useApiFailureMessage()

  if (view.kind === 'pending') {
    return <LoadingState bp={bp} label={tr('cockpit.loading')} />
  }
  if (view.kind === 'error') {
    return (
      <ErrorState
        bp={bp}
        heading={tr('cockpit.loadError.heading')}
        message={failureMessage(view.error, { offline: tr('cockpit.loadError.message') })}
        retryLabel={tr('cockpit.loadError.retry')}
        onRetry={view.onRetry}
      />
    )
  }
  const { year, answers, refresh, onYearChange, isRefreshing } = view.shared
  const styles = makeStyles(theme, bp)
  if (props.previewActive && props.isSignedIn === false && !props.sessionPending &&
      props.onContinuePath && canPreview(year, answers)) {
    return (
      <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
        <Appbar bp={bp} year={year} onYearChange={onYearChange} isRefreshing={isRefreshing} />
        <GuestEstimate key={year} year={year} onAccount={() => props.onContinuePath?.('angestellte')} onEdit={view.shared.onOpenInterview} />
      </ScrollView>
    )
  }
  const review = detail.year === year && view.shared.tileFacts && view.shared.isSignedIn ? detail.id : 'home'
  return (
    <MoreTopicsProvider>
      {/* A refresh may replace the empty view with the first figures while the year menu is open. */}
      <HorizonFrame bp={bp} refresh={refresh} page={year + '-' + review}
        header={<Appbar bp={bp} joined={joined} year={year} onYearChange={next => {
          if (next !== year) setDetail({ year: next, id: 'home' })
          onYearChange(next)
        }} isRefreshing={isRefreshing} />}
        headline={joined && <RefundHeadline key={year} year={year} estimate={estimate} joined compact={review !== 'home'} />}>
          {view.shared.maritalConflict && (
            <MaritalConflict key={year} year={year} canConfirm={view.shared.maritalConflict === 'confirm-married'} onReview={props.onOpenMasterData} />
          )}
          {view.kind === 'empty' ? (
            <CockpitEmpty {...view.shared} />
          ) : (
            <CockpitLoaded key={'year-' + year}
              {...view.shared}
              estimate={estimate}
              estimateQuery={estimateQuery}
              joined={joined}
              review={review}
              showReview={id => setDetail({ year, id })}
              summary={view.summary}
              {...(view.onOpenConfirmation ? { onOpenConfirmation: view.onOpenConfirmation } : {})}
            />
          )}
      </HorizonFrame>
    </MoreTopicsProvider>
  )
}

function useCockpitEstimate(view: ReturnType<typeof useCockpit>, props: CockpitScreenProps) {
  const loaded = view.kind === 'loaded' ? view.shared : null
  const estimateQuery = useTaxEstimateControllerGet(loaded?.year ?? props.taxYear ?? defaultTaxYear(), { query: { enabled: !!loaded?.isSignedIn } })
  const estimate = loaded?.isSignedIn && !estimateQuery.isError && !estimateQuery.isFetching ? estimateQuery.data?.data ?? null : null
  const joined = view.kind === 'loaded' && !view.summary.submission && !loaded?.maritalConflict && estimate?.kind === 'spanne' && !!estimate.result
  return { estimate, joined, estimateQuery }
}
