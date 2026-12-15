import { createContext, useContext } from 'react'
import { Text, View } from 'react-native'
import { Button, useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../i18n/resources'
import { useSelfEmploymentCapability } from '../../config/useSelfEmployment'

export const OpenBusiness = createContext<((year: number, target?: { person: 'A' | 'B'; business: number }) => void) | null>(null)

export function BusinessLink({ year, message }: { readonly year: number; readonly message: string }) {
  const open = useContext(OpenBusiness)
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const capability = useSelfEmploymentCapability()
  if (!open || !capability.enabled || !/selbst(?:st)?(?:ä|ae)ndig|freiberuf|gewerbe|kleinunternehm|buchhaltung|betriebseinnahmen|\beür\b/i.test(message)) return null
  return <View style={{ gap: t.space.s2 }}>
    <Text style={{ color: t.color.tinte }}>{tr('business.entwurf.betriebHinweis', { year })}</Text>
    <Button variant="ghost" onPress={() => open(year)} testID="chat-open-business">{tr('business.entwurf.betrieb', { year })}</Button>
  </View>
}
