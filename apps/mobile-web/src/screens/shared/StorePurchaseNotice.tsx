import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import type { StorePurchaseState } from '../../lib/native/useStorePurchase'

const KEY: Partial<Record<StorePurchaseState, string>> = {
  purchasing: 'native.purchase.purchasing',
  pending: 'native.purchase.pending',
  cancelled: 'native.purchase.cancelled',
  'failed-store': 'native.purchase.failedStore',
  'failed-server': 'native.purchase.failedServer',
  confirmed: 'native.purchase.confirmed',
}

/** What the store purchase is doing, in words: the honest pending, failed and cancelled states of ADR-0122 rule 7. */
export function StorePurchaseNotice({ state, year }: { readonly state: StorePurchaseState; readonly year: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const key = KEY[state]
  if (key === undefined) return null
  const failed = state === 'failed-store' || state === 'failed-server'
  const style: TextStyle = { ...t.type.body, color: failed ? t.color.fehler : t.color.tinte }
  return (
    <Text style={style} accessibilityRole={failed ? 'alert' : 'text'} accessibilityLiveRegion="polite" testID="store-kauf-status">
      {tr(key, { year })}
    </Text>
  )
}
