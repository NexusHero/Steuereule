import { useLinkControllerGet } from '@steuereule/api-client'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { LoadingState } from '../../screens/shared/ScreenState'
import { deferredScreen } from '../deferredScreen'
import type { Mask } from '../../routing/masks'
import { paymentReturnOf, type CockpitStackParamList } from '../../routing/routes'
import { maskScreenFor } from './maskScreen'
import { usePrintoutGate } from './usePrintoutGate'

const PrintoutScreen = deferredScreen('PrintoutScreen', async () => (await import('../../screens/printout/PrintoutScreen')).PrintoutScreen)

export function PrintoutRoute({ navigation, route }: NativeStackScreenProps<CockpitStackParamList, 'Printout'>) {
  const [target, setTarget] = useState<{ mask: Mask; partner: boolean; field: string | undefined } | null>(null)
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const year = Number(route.params?.year)
  const gate = usePrintoutGate(year, navigation)
  const household = useLinkControllerGet(year, { query: { enabled: gate === 'open' && target?.partner === true } })

  if (gate === 'loading') return <LoadingState bp={bp} label={tr('abgabe.loading')} />
  if (gate !== 'open') return null
  if (target !== null) return maskScreenFor(target.mask, year, () => setTarget(null), {
    field: target.field, fromCheck: target.mask === 'stammdaten' && !target.field,
    ...(target.partner ? { partnerName: household.data?.data.personB?.firstName?.trim() || tr('stammdaten.kopplung.personB') } : {}),
  })
  const payment = paymentReturnOf(route.params)
  return (
    <PrintoutScreen
      year={year}
      {...(payment ? { payment } : {})}
      onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('CockpitHome'))}
      onOpenMask={(mask, person, field) => {
        if (mask === 'interview' && !person && field === 'fortbildung-kosten') {
          navigation.navigate('Strom', { year, step: 'fortbildung', from: 'formular' })
          return
        }
        setTarget({ mask, partner: person === 'B', field })
      }}
      onConfirm={() => navigation.navigate('Confirmation', { year: String(year) })}
    />
  )
}
