import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { FieldProvenanceDtoScreen, usePrefillControllerGetState, usePrefillControllerYearReports } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { fieldLabelText, valueText } from '../shared/confirmationText'

const SCREENS = new Set<string>(Object.values(FieldProvenanceDtoScreen))
const isScreen = (value: string): value is FieldProvenanceDtoScreen => SCREENS.has(value)

/** `lstb.lohnsteuer` → the mask and the field, as „Prüfen & bestätigen“ names them; null for a key of no mask. */
function fieldOf(key: string): { readonly screen: FieldProvenanceDtoScreen; readonly field: string } | null {
  const dot = key.indexOf('.')
  const screen = key.slice(0, dot)
  return dot > 0 && isScreen(screen) ? { screen, field: key.slice(dot + 1) } : null
}

/**
 * ADR-0121 rule 14: a confirmed value that differs from what the tax office reported is named here, with both
 * values, as a notice. It never blocks the printout: the user may know better (a correction the employer has not
 * sent yet). Shown only while a retrieval is set up.
 */
export function PrefillDeviations({ taxYear }: { readonly taxYear: number }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const state = usePrefillControllerGetState()
  const active = state.data?.data.verfuegbar === true && state.data.data.status === 'aktiv'
  const year = usePrefillControllerYearReports(taxYear, { query: { enabled: active } })
  const deviations = active ? (year.data?.data.abweichungen ?? []) : []
  if (deviations.length === 0) return null

  return (
    <View style={styles.block} testID="plausibilitaet-belegabruf">
      <Text style={styles.heading}>{tr('plausibilitaet.belegabruf.titel')}</Text>
      {deviations.map((d) => {
        const field = fieldOf(d.key)
        if (field === null) return null
        return (
          <Text key={d.key} style={styles.item} testID={`plausibilitaet-belegabruf-${d.key}`}>
            {tr('plausibilitaet.belegabruf.zeile', {
              feld: fieldLabelText(tr, field),
              eingetragen: valueText(tr, field, d.eingetragen),
              gemeldet: valueText(tr, field, d.gemeldet),
            })}
          </Text>
        )
      })}
      <Text style={styles.item}>{tr('plausibilitaet.belegabruf.hinweis')}</Text>
    </View>
  )
}

function makeStyles(t: UiTheme) {
  return {
    block: { marginBottom: t.space.s4, padding: t.space.s3, backgroundColor: t.color.karte, borderWidth: t.space.kontur, borderColor: t.color.linieWeich, borderRadius: t.radius.s } as ViewStyle,
    heading: { ...t.type.itemTitle, color: t.color.tinte, marginBottom: t.space.s2 } as TextStyle,
    item: { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s1 } as TextStyle,
  }
}
