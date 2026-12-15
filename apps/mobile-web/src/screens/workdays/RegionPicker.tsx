import { useState } from 'react'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Chip, Input, controlLine, fieldFill, useTheme, type UiTheme } from '@steuereule/ui'
import { GERMAN_STATES, SWISS_CANTONS, type HolidayRegion } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { labelInName } from '../shared/labelInName'

const REGIONS: readonly HolidayRegion[] = [...GERMAN_STATES, ...SWISS_CANTONS]

/** The regions whose name contains what was typed, in their own order; all of them for an empty search. */
export function matchingRegions(search: string, nameOf: (code: HolidayRegion) => string): readonly HolidayRegion[] {
  const wanted = search.trim().toLocaleLowerCase('de')
  return wanted === '' ? REGIONS : REGIONS.filter((code) => nameOf(code).toLocaleLowerCase('de').includes(wanted))
}

export interface RegionPickerProps {
  readonly prefix?: string
  readonly region: HolidayRegion | null
  readonly onSelect: (region: HolidayRegion) => void
  readonly label: string
}

/**
 * Bundesland or canton as one field: it shows what is chosen, and the 22 regions with a search fold out
 * on a tap and fold away again once one is picked.
 */
export function RegionPicker({ region, onSelect, label, prefix = 'feiertage-region' }: RegionPickerProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const nameOf = (code: HolidayRegion) => tr(`arbeitstage.feiertage.regionen.${code}`)
  const matches = matchingRegions(search, nameOf)
  const shown = region === null ? tr('arbeitstage.feiertage.regionWaehlen') : nameOf(region)
  function pick(code: HolidayRegion) {
    onSelect(code)
    setOpen(false)
    setSearch('')
  }
  return (
    <View style={s.box}>
      <Pressable accessibilityRole="button" aria-expanded={open} aria-label={labelInName(label, shown)} onPress={() => setOpen((v) => !v)} style={s.field} testID={`${prefix}-auswahl`}>
        <Text style={region === null ? s.placeholder : s.value} testID={`${prefix}-gewaehlt`}>
          {shown}
        </Text>
        <StrokeIcon name={open ? 'chevronUp' : 'chevronDown'} size={20} color={t.color.tinte} />
      </Pressable>
      {open ? (
        <>
          <Input value={search} onChange={setSearch} placeholder={tr('arbeitstage.feiertage.regionSuchen')} accessibilityLabel={tr('arbeitstage.feiertage.regionSuchen')} testID={`${prefix}-suche`} />
          <View style={s.options}>
            {matches.map((code) => (
              <Chip key={code} active={region === code} onPress={() => pick(code)} testID={`${prefix}-${code}`}>
                {nameOf(code)}
              </Chip>
            ))}
          </View>
          {matches.length === 0 ? <Text style={s.none} testID={`${prefix}-keine`}>{tr('arbeitstage.feiertage.regionKeine')}</Text> : null}
        </>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s2 }
  const field: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.space.s2,
    minHeight: 48,
    paddingHorizontal: t.space.s4,
    borderRadius: t.radius.s,
    borderWidth: 1,
    borderColor: controlLine(t),
    backgroundColor: fieldFill(t),
  }
  const value: TextStyle = { ...t.type.body, color: t.color.tinte, flex: 1 }
  const placeholder: TextStyle = { ...value, color: t.color.tinte2 }
  const options: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }
  const none: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { box, field, value, placeholder, options, none }
}
