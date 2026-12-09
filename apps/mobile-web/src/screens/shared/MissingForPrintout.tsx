import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../i18n/resources'

/** The printout check's codes that have a name of their own; others (`zuLang.*`, child gaps) are only counted. */
const NAMED_FIELDS = new Set([
  'name',
  'vorname',
  'steuerId',
  'geburtsdatum',
  'strasse',
  'hausnummer',
  'plz',
  'wohnort',
  'religion',
  'familienstand',
  'iban',
  'finanzamt',
])

interface MissingForPrintoutProps {
  readonly count: number
  readonly fields: readonly string[]
  readonly style: TextStyle
  readonly testID?: string
}

/**
 * „Für den Ausdruck fehlen noch 11 Angaben: Name, Vorname, …“. The count comes from the printout check, which
 * also covers the profile (name, Steuer-ID); naming the fields keeps it from reading as a contradiction of the
 * smaller count in „Angaben für die Erklärung“, which only covers that form.
 */
export function MissingForPrintout({ count, fields, style, testID }: MissingForPrintoutProps) {
  const { t: tr } = useTranslation(APP_NS)
  const named = fields.filter((field) => NAMED_FIELDS.has(field)).map((field) => tr(`ausdruckFeld.${field}`))
  return (
    <Text style={style} testID={testID}>
      {named.length > 0
        ? tr('plausibilitaet.ausdruckOffenListe', { count, liste: named.join(', ') })
        : tr('plausibilitaet.ausdruckOffen', { count })}
    </Text>
  )
}
