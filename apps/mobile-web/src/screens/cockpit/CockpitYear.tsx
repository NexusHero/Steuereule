import { useRef, useState } from 'react'
import { Modal, Platform, Pressable, ScrollView, Text, View, type ViewInstance, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { taskSurface, useTheme } from '@steuereule/ui'
import { isRunningTaxYear, selectableTaxYears, useTaxYearClock } from '../../config/taxYear'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { COCKPIT_LAYOUT as layout } from './CockpitScreen.styles'
import { APP_NS } from '../../i18n/resources'

export function CockpitYear({ year, onChange, joined = false }: { joined?: boolean; year: number; onChange: (year: number) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { width, height } = useWindowDimensions()
  const color = joined ? t.color.nachtText : t.color.tinte
  const trigger = useRef<ViewInstance>(null)
  const selected = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  useTaxYearClock()
  const years = selectableTaxYears()
  const label = (y: number) => isRunningTaxYear(y) ? tr('cockpit.jahrLaeuft', { jahr: y }) : String(y)
  // A fast reopen must cancel the previous close's pending focus restoration.
  const pendingFocus = useRef<number | null>(null)
  const cancelFocus = () => {
    if (pendingFocus.current !== null) cancelAnimationFrame(pendingFocus.current)
    pendingFocus.current = null
  }
  const close = () => {
    cancelFocus()
    setAnchor(null)
    if (Platform.OS === 'web') pendingFocus.current = requestAnimationFrame(() => trigger.current?.focus())
  }
  const gutter = t.space.s3
  const padding = t.space.s2
  const open = () => {
    cancelFocus()
    setAnchor({ top: layout.yearTriggerMinHeight + t.space.s5, right: t.space.s4 })
    trigger.current?.measureInWindow?.((x, y, w, h) => {
      if (w > 0) setAnchor((current) => current && { top: y + h + t.space.s2, right: width - x - w })
    })
  }
  const menuWidth = Math.min(layout.yearMenuWidth, width - 2 * gutter)
  const menuHeight = Math.min(height - 2 * gutter, years.length * layout.yearRowMinHeight + 2 * (padding + t.space.kontur))
  return <>
    <Pressable ref={trigger} accessibilityRole="button" aria-expanded={anchor !== null}
      accessibilityLabel={tr('cockpit.jahrAuswahl') + ', ' + label(year)} onPress={open}
      testID="cockpit-year" style={{ flexDirection: 'row', gap: t.space.s2, alignItems: 'center', minHeight: layout.yearTriggerMinHeight,
        paddingHorizontal: t.space.s3, borderRadius: t.radius.m, backgroundColor: joined ? t.color.nachtText + '20' : taskSurface(t) }}>
      <Text style={{ ...t.type.label, color }}>{label(year)}</Text>
      <StrokeIcon name={anchor ? 'chevronUp' : 'chevronDown'} size={18} color={color} />
    </Pressable>
    {anchor && <Modal transparent visible onShow={() => { pendingFocus.current = requestAnimationFrame(() => selected.current?.focus()) }} onRequestClose={close} animationType="none">
      <View style={{ flex: 1 }} accessibilityViewIsModal>
        <Pressable accessible={false} focusable={false} tabIndex={-1}
          onFocus={() => selected.current?.focus()} onPress={close} testID="cockpit-year-dismiss" style={{ flex: 1 }} />
        <View style={{ position: 'absolute', top: Math.max(gutter, Math.min(anchor.top, height - menuHeight - gutter)),
          right: Math.max(gutter, Math.min(anchor.right, width - menuWidth - gutter)), width: menuWidth, maxHeight: menuHeight,
          padding, backgroundColor: t.color.karte, borderRadius: t.radius.m, borderWidth: t.space.kontur, borderColor: t.color.linieWeich }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <View accessibilityRole="radiogroup" accessibilityLabel={tr('cockpit.jahrAuswahl')}>
              {years.map((y, index) => <Pressable key={y} ref={y === year ? selected : undefined}
                accessibilityRole="radio" tabIndex={0} aria-checked={y === year} accessibilityState={{ checked: y === year }}
                {...(Platform.OS === 'web' ? ({
                  onKeyDown: (event: { key: string; preventDefault(): void; currentTarget: HTMLElement }) => {
                    const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 :
                      event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0
                    if (!delta) return
                    cancelFocus()
                    event.preventDefault()
                    const target = (index + delta + years.length) % years.length
                    const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')
                    radios?.[target]?.focus()
                  },
                } as object) : {})}
                testID={`jahr-${y}`} onPress={() => { close(); if (year !== y) onChange(y) }}
                style={{ minHeight: layout.yearRowMinHeight, borderRadius: t.radius.s, paddingHorizontal: t.space.s3, alignItems: 'center',
                  flexDirection: 'row', justifyContent: 'space-between', backgroundColor: year === y ? taskSurface(t) : t.color.karte }}>
                <Text style={{ ...t.type.label, color: t.color.tinte, flexShrink: 1 }}>{label(y)}</Text>
                {year === y && <StrokeIcon name="check" size={18} color={t.color.tinte} />}
              </Pressable>)}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </>
}

