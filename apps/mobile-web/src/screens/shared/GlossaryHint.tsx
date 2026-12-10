import { useState } from 'react'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme, controlLine } from '@steuereule/ui'
import type { EntryStepId } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { DisclosureLabel } from './Glyphs'

/** The keys of a term's explanation and example in the translation files. */
interface GlossaryEntry {
  readonly summary: string
  readonly example: string
}

const GLOSSARY: Partial<Record<EntryStepId, GlossaryEntry>> = {
  dhf: { summary: 'glossar.eintraege.dhf.erklaerung', example: 'glossar.eintraege.dhf.beispiel' },
  lohnersatz: { summary: 'glossar.eintraege.lohnersatz.erklaerung', example: 'glossar.eintraege.lohnersatz.beispiel' },
  nebenjob: { summary: 'glossar.eintraege.nebenjob.erklaerung', example: 'glossar.eintraege.nebenjob.beispiel' },
  abfindung: { summary: 'glossar.eintraege.abfindung.erklaerung', example: 'glossar.eintraege.abfindung.beispiel' },
  'kv-pv': { summary: 'glossar.eintraege.kvPv.erklaerung', example: 'glossar.eintraege.kvPv.beispiel' },
  'kv-krankengeld': { summary: 'glossar.eintraege.kvKrankengeld.erklaerung', example: 'glossar.eintraege.kvKrankengeld.beispiel' },
  riester: { summary: 'glossar.eintraege.riester.erklaerung', example: 'glossar.eintraege.riester.beispiel' },
  'riester-art': { summary: 'glossar.eintraege.riesterArt.erklaerung', example: 'glossar.eintraege.riesterArt.beispiel' },
  'riester-einnahmen-vorjahr': { summary: 'glossar.eintraege.riesterEinnahmenVorjahr.erklaerung', example: 'glossar.eintraege.riesterEinnahmenVorjahr.beispiel' },
  einkuenfte: { summary: 'glossar.eintraege.einkuenfte.erklaerung', example: 'glossar.eintraege.einkuenfte.beispiel' },
  'kap-depot': { summary: 'glossar.eintraege.kapDepot.erklaerung', example: 'glossar.eintraege.kapDepot.beispiel' },
  'gesundheit-gate': { summary: 'glossar.eintraege.gesundheitGate.erklaerung', example: 'glossar.eintraege.gesundheitGate.beispiel' },
  'vorauszahlungen-gate': { summary: 'glossar.eintraege.vorauszahlungenGate.erklaerung', example: 'glossar.eintraege.vorauszahlungenGate.beispiel' },
  'ae-weitere-person': { summary: 'glossar.eintraege.aeWeiterePerson.erklaerung', example: 'glossar.eintraege.aeWeiterePerson.beispiel' },
  'ae-haushaltsgemeinschaft': { summary: 'glossar.eintraege.aeHaushaltsgemeinschaft.erklaerung', example: 'glossar.eintraege.aeHaushaltsgemeinschaft.beispiel' },
  'ch-nichtrueckkehrtage': { summary: 'glossar.eintraege.chNichtrueckkehrtage.erklaerung', example: 'glossar.eintraege.chNichtrueckkehrtage.beispiel' },
}

export function hasGlossaryEntry(stepId: EntryStepId): boolean {
  return GLOSSARY[stepId] !== undefined
}

export function GlossaryHint({ stepId }: { readonly stepId: EntryStepId }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)

  const entry = GLOSSARY[stepId]
  if (!entry) return null

  const toggleLabel = open ? tr('glossar.toggleOffen') : tr('glossar.toggle')

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={styles.toggleBtn}
        testID={`glossar-toggle-${stepId}`}
      >
        <DisclosureLabel open={open} style={styles.toggleText}>{toggleLabel}</DisclosureLabel>
      </Pressable>
      {open ? (
        <View style={styles.box} testID={`glossar-text-${stepId}`}>
          <Text style={styles.summary}>{tr(entry.summary)}</Text>
          <Text style={styles.example}>{tr(entry.example)}</Text>
        </View>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const wrap: ViewStyle = {
    marginBottom: t.space.s3,
  }
  const toggleBtn: ViewStyle = {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: t.space.s2,
    borderRadius: t.radius.pille,
    borderWidth: 1,
    borderColor: controlLine(t),
    backgroundColor: t.color.karte,
  }
  const toggleText: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte2,
  }
  const box: ViewStyle = {
    marginTop: t.space.s2,
    padding: t.space.s3,
    borderRadius: t.radius.s,
    borderWidth: 1,
    borderColor: t.color.linie,
    backgroundColor: t.color.karte,
    gap: t.space.s1,
  }
  const summary: TextStyle = {
    ...t.type.small,
    color: t.color.tinte,
  }
  const example: TextStyle = {
    ...t.type.metaLarge,
    color: t.color.tinte2,
  }
  return { wrap, toggleBtn, toggleText, box, summary, example }
}
