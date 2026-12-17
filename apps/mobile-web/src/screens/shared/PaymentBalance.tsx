import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { formatEuro } from '@steuereule/core'
import type { TaxEstimateDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { resultFigure } from './resultFigure'

/** The API balance already includes the credit. Undo it only for the explanatory first line. */
export function PaymentBalance({ estimate }: { readonly estimate: TaxEstimateDto | null }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const paid = estimate?.prepayments
  if (estimate?.kind !== 'spanne' || !estimate.result || paid == null || paid <= 0) return null
  const { from, to } = estimate.result
  const before = resultFigure({ from: Math.round((from - paid) * 100) / 100, to: Math.round((to - paid) * 100) / 100 }, tr)
  const labels = { refund: 'erstattung', backPayment: 'nachzahlung', even: 'ergebnis', either: 'ergebnis' } as const
  const line = { ...t.type.small, color: t.color.tinte2 }
  return (
    <View testID="saldo-vorauszahlungen" style={{ gap: t.space.s1 }}>
      <Text style={line}>{tr('strom.fertig.vorZahlungen')} · {tr(`strom.fertig.${labels[before.side]}`)} {before.value}</Text>
      <Text style={line}>{tr('strom.fertig.angerechnet', { betrag: formatEuro(paid) })}</Text>
    </View>
  )
}
