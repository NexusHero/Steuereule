import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Sheet } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'
import { blurActiveInput } from '../lib/blurActiveInput'
import type { CockpitStackParamList } from '../routing/routes'
import { InsideSheetContext } from '../screens/shared/BackButton'

export interface CockpitSheetProps {
  readonly navigation: NativeStackNavigationProp<CockpitStackParamList>
  readonly children: ReactNode
  /**
   * Where „Schließen“ leads when it is not the Cockpit: a mask opened from another page returns there. Inside a
   * sheet the mask's own back arrow gives way to this close (design audit #682), so it has to go where that went.
   */
  readonly onClose?: () => void
}

export function CockpitSheet({ navigation, children, onClose }: CockpitSheetProps) {
  const { t: tr } = useTranslation(APP_NS)
  // WEB-40 / NM-05: the X, the backdrop, Escape and the browser's back wait for the mask's pending saves; the
  // stack's guardedStackRoute holds the guard of this route.

  function close() {
    blurActiveInput()
    if (onClose) {
      onClose()
      return
    }
    const hasHome = navigation.getState().routes.some((r) => r.name === 'CockpitHome')
    if (hasHome) {
      navigation.navigate('CockpitHome', undefined, { pop: true })
    } else {
      navigation.replace('CockpitHome')
    }
  }

  return (
    // Every cockpit sheet holds a mask (LStB, Kapital, Kinder …): a reading column, not a wide panel.
    <Sheet onClose={close} closeLabel={tr('sheet.schliessen')} width="flow">
      <InsideSheetContext.Provider value>{children}</InsideSheetContext.Provider>
    </Sheet>
  )
}
