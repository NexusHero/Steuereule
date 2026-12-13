import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { useLstbControllerGetLstb } from '@steuereule/api-client'
import { formatEuro, riesterIncomeFromWage } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

/**
 * Riester's income of the year before (Anlage AV) from that year's wage tax certificate, capped at the pension
 * contribution ceiling (ADR-0101 §22). Offered on a click in the catalogue and in the Strom; nothing without that wage.
 */
export function RiesterIncomeSuggestion({ wageYear, person, onTake }: { readonly wageYear: number; readonly person: 'A' | 'B'; readonly onTake: (value: number) => void }) {
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(useTheme())
  const certificate = useLstbControllerGetLstb(wageYear, person === 'B' ? { person: 'B' } : undefined, { query: { retry: false } }).data?.data
  const wage = certificate?.bruttoarbeitslohn.kind === 'erfasst' ? (certificate.bruttoarbeitslohn.value ?? null) : null
  const suggestion = wage === null ? null : riesterIncomeFromWage(wageYear, wage)
  if (suggestion === null) return null
  return (
    <View style={s.box}>
      <Button variant="leise" onPress={() => onTake(suggestion.amountEur)} testID="riester-einnahmen-aus-lstb">
        {tr('katalog.riesterAusLstb', { year: wageYear, amount: formatEuro(suggestion.amountEur) })}
      </Button>
      <Text style={s.hint}>{tr(suggestion.capped ? 'katalog.riesterAusLstbGedeckelt' : 'katalog.riesterAusLstbHinweis')}</Text>
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s1, marginTop: t.space.s2 }
  const hint: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { box, hint }
}
