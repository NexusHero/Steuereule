import { canPreview } from '../shared/guestPreview'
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
  const { year, deadlineAnswers, onYearChange, isRefreshing } = view.shared
  if (props.previewActive && props.isSignedIn === false && !props.sessionPending &&
      props.onContinuePath && canPreview(year, deadlineAnswers)) {
    const styles = makeStyles(theme, bp)
    return (
      <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
        <Appbar year={year} onYearChange={onYearChange} isRefreshing={isRefreshing} />
        <GuestEstimate key={year} year={year} onAccount={() => props.onContinuePath?.('angestellte')} onEdit={view.shared.onOpenInterview} />
      </ScrollView>
    )
  }
  return (
    <MoreTopicsProvider>
      {view.kind === 'empty' ? (
        <CockpitEmpty {...view.shared} />
      ) : (
        <CockpitLoaded
          {...view.shared}
          summary={view.summary}
          confirmation={view.confirmation}
          assistantTaskCount={view.assistantTaskCount}
          {...(view.onOpenConfirmation ? { onOpenConfirmation: view.onOpenConfirmation } : {})}
        />
      )}
    </MoreTopicsProvider>
  )
}
