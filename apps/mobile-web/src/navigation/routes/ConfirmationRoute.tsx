import { useEffect, useState } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { deferredScreen } from '../deferredScreen'
import type { ConfirmationForm } from '../../screens/confirmation/ConfirmationScreen'
import type { Mask } from '../../routing/masks'
import type { CockpitStackParamList } from '../../routing/routes'
import { maskScreenFor } from './maskScreen'

const ConfirmationScreen = deferredScreen('ConfirmationScreen', async () => (await import('../../screens/confirmation/ConfirmationScreen')).ConfirmationScreen)

/**
 * „Einzeln ändern“ (H2-2, WEB-18): every mask a value can live on opens its own screen, and coming back returns to
 * „Prüfen & bestätigen“. The profile is a tab of its own, so it is opened there.
 *
 * The switch is exhaustive: a form added to `ConfirmationForm` without a mask here does not type-check, instead of
 * silently showing „Prüfen & bestätigen“ again.
 */
function confirmationMaskFor(form: ConfirmationForm): Mask | 'profil' {
  switch (form) {
    case 'profil':
      return 'profil'
    case 'stammdaten':
    case 'kopplung':
      return 'stammdaten'
    case 'commute':
    case 'chLohnausweis':
    case 'kind':
    case 'assessment':
    case 'interview':
    case 'lstb':
    case 'rente':
    case 'kapital':
    case 'vermietung':
    case 'vorauszahlung':
      return form
  }
}

export function ConfirmationRoute({ navigation, route }: NativeStackScreenProps<CockpitStackParamList, 'Confirmation'>) {
  const [open, setOpen] = useState<{ mask: Mask | 'profil'; field: string | undefined } | null>(null)
  const mask = open?.mask ?? null
  const year = Number(route.params?.year)
  useEffect(() => {
    if (!Number.isInteger(year)) navigation.replace('CockpitHome')
  }, [year, navigation])
  useEffect(() => {
    if (mask !== 'profil') return
    setOpen(null)
    navigation.getParent()?.navigate('Profile', { screen: 'ProfileHome' })
  }, [mask, navigation])
  if (!Number.isInteger(year)) return null
  if (mask !== null && mask !== 'profil') {
    return maskScreenFor(mask, year, () => setOpen(null), {
      field: open?.field,
      onSwitchTaxYear: (nextYear) => navigation.setParams({ year: String(nextYear) }),
    })
  }
  return (
    <ConfirmationScreen
      year={year}
      onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('CockpitHome'))}
      onOpenScreen={(next, field) => setOpen({ mask: confirmationMaskFor(next), field })}
    />
  )
}
