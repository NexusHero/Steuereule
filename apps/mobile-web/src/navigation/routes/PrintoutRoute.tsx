import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { LoadingState } from '../../screens/shared/ScreenState'
import { PrintoutScreen } from '../../screens/printout/PrintoutScreen'
import type { Mask } from '../masks'
import { paymentReturnOf, type CockpitStackParamList } from '../routes'
import { maskScreenFor } from './maskScreen'
import { usePrintoutGate } from './usePrintoutGate'

export function PrintoutRoute({ navigation, route }: NativeStackScreenProps<CockpitStackParamList, 'Printout'>) {
  const [mask, setMask] = useState<Mask | null>(null)
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const year = Number(route.params?.year)
  const gate = usePrintoutGate(year, navigation)

  if (gate === 'loading') return <LoadingState bp={bp} label={tr('abgabe.loading')} />
  if (gate !== 'open') return null
  if (mask !== null) return maskScreenFor(mask, year, () => setMask(null))
  const payment = paymentReturnOf(route.params)
  return (
    <PrintoutScreen
      year={year}
      {...(payment ? { payment } : {})}
      onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('CockpitHome'))}
      onOpenMask={setMask}
      onConfirm={() => navigation.navigate('Confirmation', { year: String(year) })}
    />
  )
}
