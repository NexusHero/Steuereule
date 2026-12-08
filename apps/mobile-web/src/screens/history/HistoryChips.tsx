import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { controlLine, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { CHIP_GROUPS, viewKey, type HistoryView } from './historyAnalysis'
import { historyStyles } from './historyStyles'
import type { HistoryGroupTab } from './historyInsights'

export interface HistoryChipsProps {
  /** The picked key figure or analysis; null while one of the household's areas is picked. */
  readonly active: HistoryView | null
  readonly onPick: (view: HistoryView) => void
  /** False where the KPI tiles above already pick the four key figures: the same choice is not offered twice. */
  readonly keyFigures: boolean
  /** The household's own areas (ADR-0099 §3, §7); a tap on the picked one closes it. */
  readonly areas: readonly HistoryGroupTab[]
  readonly area: HistoryGroupTab | null
  readonly onPickArea: (area: HistoryGroupTab | null) => void
  /** A heading over the areas, where they stand below the two chip groups on a narrow screen. */
  readonly areaHeading: boolean
}

const sameView = (a: HistoryView | null, b: HistoryView): boolean => a !== null && a.kind === b.kind && viewKey(a) === viewKey(b)

/**
 * What the Verlauf's chart shows, as chips (ADR-0126 §7): two groups, what it came to and why, then the
 * household's own areas. Every row wraps; nothing hides behind a scroll.
 */
export function HistoryChips({ active, onPick, keyFigures, areas, area, onPickArea, areaHeading }: HistoryChipsProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const areaLabel = tr('verlauf.gruppe.mehr')
  return (
    <>
      {CHIP_GROUPS.map((group) => {
        const title = tr(`verlauf.chipGruppe.${group.id}`)
        return (
          <View key={group.id} style={s.chipGroup}>
            <Text style={s.eyebrow}>{title}</Text>
            <View style={s.chips} role="tablist" accessibilityLabel={title}>
              {group.views
                .filter((view) => keyFigures || view.kind === 'analysis')
                .map((view) => (
                  <Chip
                    key={viewKey(view)}
                    label={view.kind === 'metric' ? tr(`verlauf.kennzahl.${view.metric}.label`) : tr(`verlauf.auswertung.${view.analysis}.label`)}
                    active={sameView(active, view)}
                    onPress={() => onPick(view)}
                    testID={view.kind === 'metric' ? `verlauf-kennzahl-${view.metric}` : `verlauf-auswertung-${view.analysis}`}
                  />
                ))}
            </View>
          </View>
        )
      })}
      {areas.length > 0 ? (
        <>
          {areaHeading ? <Text style={s.eyebrow}>{areaLabel}</Text> : null}
          <View style={s.chips} role="tablist" accessibilityLabel={areaLabel}>
            {areas.map((a) => (
              <Chip key={a} label={tr(`verlauf.gruppe.tab.${a}`)} active={area === a} onPress={() => onPickArea(area === a ? null : a)} testID={`verlauf-bereich-${a}`} />
            ))}
          </View>
        </>
      ) : null}
    </>
  )
}

function Chip({ label, active, onPress, testID }: { readonly label: string; readonly active: boolean; readonly onPress: () => void; readonly testID: string }) {
  const t = useTheme()
  const s = makeStyles(t)
  return (
    <Pressable role="tab" aria-selected={active} accessibilityState={{ selected: active }} onPress={onPress} style={[s.chip, active ? s.chipActive : null]} testID={testID}>
      <Text style={[s.chipText, active ? s.chipTextActive : null]}>{label}</Text>
    </Pressable>
  )
}

function makeStyles(t: UiTheme) {
  const { eyebrow } = historyStyles(t)
  const chipGroup: ViewStyle = { gap: 4 }
  const chips: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: 2 }
  const chip: ViewStyle = { borderWidth: t.space.kontur, borderColor: controlLine(t), backgroundColor: t.color.karte, borderRadius: t.radius.pille, paddingHorizontal: t.space.s3, paddingVertical: 6, minHeight: 44, justifyContent: 'center' }
  const chipActive: ViewStyle = { backgroundColor: t.color.funke, ...t.shadow.hartS }
  const chipText: TextStyle = { ...t.type.label, color: t.color.tinte }
  const chipTextActive: TextStyle = { color: t.color.nacht }
  return { eyebrow, chipGroup, chips, chip, chipActive, chipText, chipTextActive }
}
