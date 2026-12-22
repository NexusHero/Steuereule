import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { horizonType, inkOnFunke, useReducedMotion, useTheme } from '@steuereule/ui'
import { formatEuro, formatEuroRange } from '@steuereule/core'
import type { TaxEstimateDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { type ResultSide, resultFigure } from '../shared/resultFigure'
import { useCockpitLayout } from './HorizonFrame'

const labels = {
  even: 'cockpit.hero.ergebnisLabel', refund: 'cockpit.hero.erstattungLabel',
  backPayment: 'cockpit.hero.nachzahlungLabel', either: 'cockpit.hero.ergebnisLabel',
} as const satisfies Record<ResultSide, string>

interface Props {
  estimate: TaxEstimateDto
  compact: boolean
  joined: boolean
  expanded: boolean
  toggle: () => void
}

export function HorizonFigure({ estimate, compact, joined, expanded, toggle }: Props) {
  const t = useTheme()
  const { bp, beside, short: low } = useCockpitLayout()
  const { t: tr } = useTranslation(APP_NS)
  const { height, width, fontScale } = useWindowDimensions()
  const [measured, measure] = useState(0)
  const result = estimate.result
  if (!result) return null
  const { side, value } = resultFigure(result, tr)
  const middle = result.from !== result.to && (side === 'refund' || side === 'backPayment')
    ? formatEuro(Math.abs(Math.round((result.from + result.to) / 2))) : null
  const short = (compact || low) && !beside
  const inset = bp === 's' ? t.space.s5 : t.space.s6
  const room = measured || width || 320
  const available = (room - 2 * inset) / Math.max(1, fontScale || 1)
  const amount = horizonType(available, (middle ?? value).length + (middle ? 2 : 0), short, height || 720)
  const color = t.color.nachtText
  const secondary = { ...t.type.body, color, opacity: 0.85, fontVariant: ['tabular-nums'] as ['tabular-nums'] }
  const distribution = !short && joined && bp !== 's' && height >= 620
  return <View style={{ overflow: 'hidden', backgroundColor: t.color.nacht, borderRadius: joined ? 0 : t.radius.lg, flexGrow: beside ? 1 : 0 }}
    onLayout={event => measure(event.nativeEvent.layout.width)}>
    <View testID="cockpit-erstattung" style={{ paddingHorizontal: inset, paddingTop: !joined ? t.space.s4 : beside ? t.space.s6 : 0,
      gap: t.space.s1, paddingBottom: t.space.s2 }}>
      <Text style={secondary}>{tr(labels[side])}</Text>
      {side === 'either' ? <Text style={{ ...t.type.headline, color }}>{tr('cockpit.reading.either')}</Text> : null}
      {middle ? <View testID="cockpit-erstattung-mitte" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: t.space.s2 }}>
        <Text style={secondary}>{tr('cockpit.hero.mitte', { betrag: '' })}</Text>
        <Text style={[amount, { color }]}>{middle}</Text>
      </View> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s1, justifyContent: 'space-between', alignItems: 'center' }}>
        <Text testID="cockpit-erstattung-betrag" style={[middle || side === 'either' ? secondary : amount, { color }]}>{value}</Text>
        <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={toggle} style={{ minHeight: 44, justifyContent: 'center',
          paddingHorizontal: t.space.s3, borderRadius: t.radius.pille, backgroundColor: color + '18' }}>
          <Text style={{ ...t.type.labelStrong, color }}>{tr('cockpit.reading.math')}</Text>
        </Pressable>
      </View>
      {side === 'even' && <Text testID="cockpit-ausgeglichen" style={secondary}>{tr('cockpit.hero.ausgeglichen')}</Text>}
    </View>
    <HorizonArc width={room} side={side} compact={short} refund={result.from > 0 ? (result.from + result.to) / 2 : 0}>
      {distribution && <EstimateFacts estimate={estimate} positive={result.from > 0} />}
    </HorizonArc>
  </View>
}

/** The horizon never crosses the numbers. Only the decorative circle moves, never the controls. */
function HorizonArc({ width, refund, side, compact, children }: {
  width: number; refund: number; side: ResultSide; compact: boolean; children: React.ReactNode
}) {
  const t = useTheme()
  const { beside } = useCockpitLayout()
  const reduced = useReducedMotion()
  const [height, setHeight] = useState(0)
  const [content, setContent] = useState(0)
  const positive = refund > 0
  const travel = Math.max(0, height - content - (content ? width * 0.076 + t.space.s4 : t.space.s5))
  const offset = Math.exp(-refund / 1500)
  const shift = useRef(new Animated.Value(reduced || !positive ? offset : 1)).current
  useEffect(() => {
    if (reduced || !positive) {
      shift.setValue(offset)
      return
    }
    const animation = Animated.timing(shift, { toValue: offset, duration: 500, easing: Easing.bezier(0.2, 0.9, 0.3, 1), useNativeDriver: false })
    animation.start()
    return () => animation.stop()
  }, [offset, positive, reduced, shift])
  const diameter = Math.max(3.4 * width, height * 2)
  return <View testID={'cockpit-horizon-' + side} onLayout={e => setHeight(e.nativeEvent.layout.height)}
    style={{ overflow: 'hidden', flexGrow: beside ? 1 : 0, justifyContent: 'flex-end', minHeight: compact ? t.space.s4 : children ? Math.max(width * 0.25, 180) : 64,
      paddingTop: children ? width * 0.076 + t.space.s4 + t.space.s7 : 0 }}>
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: (width - diameter) / 2, width: diameter, height: diameter,
      borderRadius: diameter / 2, backgroundColor: positive ? t.color.funke : t.color.nachtKarte,
      borderWidth: positive ? 0 : t.space.kontur, borderColor: t.color.linieFeld,
      transform: [{ translateY: shift.interpolate({ inputRange: [0, 1], outputRange: [0, travel], extrapolate: 'clamp' }) }] }} />
    <View onLayout={e => setContent(e.nativeEvent.layout.height)}>{children}</View>
  </View>
}

/** Show actual terms of the assessment. Assigning a saving to a topic would depend on its position. */
function EstimateFacts({ estimate, positive }: { estimate: TaxEstimateDto; positive: boolean }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const color = positive ? inkOnFunke(t) : t.color.nachtText
  const facts = [
    ['cockpit.reading.basis', estimate.taxableIncome],
    ['cockpit.reading.tax', estimate.incomeTax],
    ['cockpit.reading.credit', estimate.anrechnung],
    ['cockpit.reading.advance', estimate.prepayments],
  ] as const
  if (!facts.some(([, v]) => v != null)) return null
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s4, padding: t.space.s6 }}>
    {facts.map(([key, v]) => v != null && <View key={key} style={{ flexGrow: 1, flexBasis: '40%', gap: t.space.s1,
      paddingTop: t.space.s2, borderTopWidth: t.space.kontur, borderColor: color + '42' }}>
      <Text style={{ ...t.type.small, color }}>{tr(key)}</Text>
      <Text style={{ ...t.type.cardTitle, color, fontVariant: ['tabular-nums'] }}>
        {typeof v === 'number' ? formatEuro(v) : v.from === v.to ? formatEuro(v.from) : formatEuroRange(v.from, v.to)}
      </Text>
    </View>)}
  </View>
}
