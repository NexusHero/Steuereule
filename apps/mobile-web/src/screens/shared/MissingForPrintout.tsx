import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../i18n/resources'

/** Names in the master-data and household sections. Never expose a raw API identifier. */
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
  zulageBruttolohn: { mask: 'chLohnausweis', person: 'A' },
  zulageBruttolohnB: { mask: 'chLohnausweis', person: 'B' },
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
    if (field === 'unbestaetigt.personB') return [tr('plausibilitaet.pruefenB')]
    if (field === 'personB.zustimmung') return [tr('plausibilitaet.zustimmungB')]
    if (field === 'personADruckt') return [tr('plausibilitaet.zusammenfassung')]
    if (field === 'ehegatte') return [tr('plausibilitaet.ehegatte')]
    if (field === 'vermietung') return [tr('ausdruck.anlagen.anlageV')]
    if (field === 'kapital') return [tr('ausdruck.anlagen.anlageKap')]
    if (field === 'riester') return [tr('strom.thema.riester')]
    if (field.startsWith('unbestaetigt.')) {
      const anlage = tr(`bestaetigung.anlagen.${field.slice('unbestaetigt.'.length)}`, { defaultValue: '' })
      return anlage ? [tr('plausibilitaet.pruefen', { anlage })] : []
    }
    if (field.startsWith('zuLang.') || field.startsWith('nichtDruckbar.')) {
      const id = field.slice(field.indexOf('.') + 1)
      const feld = NAMED_FIELDS.has(id) ? tr(`ausdruckFeld.${id}`)
        : tr(`ausdruck.feldNamen.${id.replace('.', '_')}`, { defaultValue: tr('plausibilitaet.druckfeld') })
      return [tr(field.startsWith('zuLang.') ? 'plausibilitaet.zuLang' : 'plausibilitaet.zeichen', { feld })]
    }
    const label = Object.hasOwn(PRINT_CORRECTIONS, field) || field.startsWith('anlage')
      ? tr(`ausdruck.anlagen.${field}`, { defaultValue: '' }) : ''
    return label ? [label] : []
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
