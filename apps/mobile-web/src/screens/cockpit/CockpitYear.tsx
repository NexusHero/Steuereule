import { useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View, type ViewInstance, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { isRunningTaxYear, selectableTaxYears, useTaxYearClock } from '../../config/taxYear'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'

export function CockpitYear({ year, onChange }: { year: number; onChange: (year: number) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { width, height } = useWindowDimensions()
  const trigger = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  useTaxYearClock()
  const years = selectableTaxYears()
  const label = (y: number) => isRunningTaxYear(y) ? tr('cockpit.jahrLaeuft', { jahr: y }) : String(y)
  const close = () => setAnchor(null)
  const open = () => {
    setAnchor({ top: 64, right: t.space.s4 })
    trigger.current?.measureInWindow?.((x, y, w, h) => {
      if (w > 0) setAnchor((current) => current && { top: y + h + t.space.s2, right: width - x - w })
    })
  }
  const menuWidth = Math.min(196, width - 24)
  const menuHeight = Math.min(height - 24, years.length * 48 + 16)
  return <>
    <Pressable ref={trigger} accessibilityRole="button" aria-expanded={anchor !== null}
      accessibilityLabel={tr('cockpit.jahrAuswahl') + ', ' + label(year)} onPress={open}
      testID="cockpit-year" style={{ flexDirection: 'row', gap: t.space.s2, alignItems: 'center', minHeight: 44,
        paddingHorizontal: t.space.s3, borderRadius: t.radius.m, backgroundColor: t.color.kiWeich }}>
      <Text style={{ ...t.type.label, color: t.color.tinte }}>{year}</Text>
      <StrokeIcon name={anchor ? 'chevronUp' : 'chevronDown'} size={18} color={t.color.tinte} />
    </Pressable>
    {anchor && <Modal transparent visible onRequestClose={close} animationType="none">
      <View style={{ flex: 1 }} accessibilityViewIsModal>
        <Pressable accessible={false} onPress={close} testID="cockpit-year-dismiss" style={{ flex: 1 }} />
        <View style={{ position: 'absolute', top: Math.max(12, Math.min(anchor.top, height - menuHeight - 12)),
          right: Math.max(12, Math.min(anchor.right, width - menuWidth - 12)), width: menuWidth, maxHeight: menuHeight,
          padding: 6, backgroundColor: t.color.karte, borderRadius: t.radius.m, borderWidth: 1, borderColor: t.color.linieWeich }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            {years.map((y) => <Pressable key={y} accessibilityRole="button" accessibilityState={{ selected: y === year }}
              testID={`jahr-${y}`} onPress={() => { close(); if (year !== y) onChange(y) }}
              style={{ minHeight: 48, borderRadius: t.radius.s, paddingHorizontal: t.space.s3, alignItems: 'center',
                flexDirection: 'row', justifyContent: 'space-between', backgroundColor: year === y ? t.color.kiWeich : t.color.karte }}>
              <Text style={{ ...t.type.label, color: t.color.tinte, flexShrink: 1 }}>{label(y)}</Text>
              {year === y && <StrokeIcon name="check" size={18} color={t.color.tinte} />}
            </Pressable>)}
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </>
}

