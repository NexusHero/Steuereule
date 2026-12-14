import type { ComponentType } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useBreakpoint } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../i18n/resources'
import { LoadingState, LoadFailedState } from '../screens/shared/ScreenState'

// Specialist routes load only on first use. A failed download can be retried in place.
export function deferredScreen<P extends object>(name: string, load: () => Promise<ComponentType<P>>) {
  return function DeferredScreen(props: P) {
    const bp = useBreakpoint()
    const { t } = useTranslation(APP_NS)
    const screen = useQuery({ queryKey: ['screen', name], queryFn: load, staleTime: Infinity })
    if (screen.isError) return <LoadFailedState bp={bp} error={screen.error} onRetry={() => void screen.refetch()} />
    if (!screen.data) return <LoadingState bp={bp} label={t('shared.loadingScreen')} />
    const Loaded = screen.data
    return <Loaded {...props} />
  }
}
