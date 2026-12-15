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
  'personB',
  'grenzgaenger',
  'kinder',
])

/** Year-specific issues which the standard personal details screen cannot resolve. */
export const PRINT_CORRECTIONS: Readonly<Record<string, { readonly mask: 'commute' | 'chLohnausweis' | 'lstb'; readonly person: 'A' | 'B' }>> = {
  anlageNKlassen: { mask: 'lstb', person: 'A' },
  anlageNKlassenB: { mask: 'lstb', person: 'B' },
  grenzgaengerPersonB: { mask: 'chLohnausweis', person: 'B' },
  taggeldAnspruch: { mask: 'chLohnausweis', person: 'A' },
  taggeldAnspruchB: { mask: 'chLohnausweis', person: 'B' },
  beitragFehlt: { mask: 'chLohnausweis', person: 'A' },
  beitragFehltB: { mask: 'chLohnausweis', person: 'B' },
  beitragPruefen: { mask: 'chLohnausweis', person: 'A' },
  beitragPruefenB: { mask: 'chLohnausweis', person: 'B' },
  homeofficeArbeitsplatz: { mask: 'commute', person: 'A' },
  homeofficeArbeitsplatzB: { mask: 'commute', person: 'B' },
  arbeitswegUnvollstaendig: { mask: 'commute', person: 'A' },
  arbeitswegUnvollstaendigB: { mask: 'commute', person: 'B' },
}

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
  const named = fields.flatMap((field) => {
    if (NAMED_FIELDS.has(field)) return [tr(`ausdruckFeld.${field}`)]
    if (Object.hasOwn(PRINT_CORRECTIONS, field)) return [tr(`ausdruck.anlagen.${field}`)]
    return []
  })
  if (named.length > 0 && named.length < count) {
    named.push(tr('plausibilitaet.ausdruckWeitere', { count: count - named.length }))
  }
  return (
    <Text style={style} testID={testID}>
      {named.length > 0
        ? tr('plausibilitaet.ausdruckOffenListe', { count, liste: named.join(', ') })
        : tr('plausibilitaet.ausdruckOffen', { count })}
    </Text>
  )
}
