import { useId, useState, type ReactNode } from 'react'
import { Pressable, Text, View, type LayoutChangeEvent, type TextStyle, type ViewStyle } from 'react-native'
import { Circle, Defs, G, Line, Pattern, Rect, Svg, Text as SvgText } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { formatNumberIn } from '../../i18n/localeFormat'
import { APP_NS } from '../../i18n/resources'
import type { ChartColumn, ChartModel, GapReason, SegmentKind } from './historyChartModel'
import { thousands } from './historyFormat'

export interface HistoryChartProps {
  readonly model: ChartModel
  readonly selectedYear: number | null
  readonly onSelectYear: (year: number) => void
  readonly accessibilityLabel: string
  readonly height: number
  readonly testID: string
}

/** The word a gap shows on the baseline. */
const GAP_LABEL: Readonly<Record<GapReason, string>> = {
  offen: 'verlauf.chart.offen',
  nichtAblesbar: 'verlauf.chart.nichtAblesbar',
  ohneBescheid: 'verlauf.chart.ohneBescheid',
  nichtGemessen: 'verlauf.chart.nichtGemessen',
}

const X0 = 40
const RIGHT = 8
const Y0 = 28
const BOTTOM = 8

/** How a mark is filled: a flat ink step, diagonal lines, crossed lines, or the card showing through. */
export type SegmentTexture = 'solid' | 'hatch' | 'cross' | 'open'

export interface SegmentPaint {
  readonly texture: SegmentTexture
  /** The flat colour of a solid mark; the colour of the lines of a textured one. */
  readonly fill: string
  /** The edge, where the fill alone would not be seen on the card. */
  readonly outline: string | null
}

/**
 * What each part of a stacked bar is painted with. Graphit draws money without red, green or violet,
 * and grey steps alone cannot hold four parts apart at 3:1, so the parts differ by ink step and
 * texture. Lime stays for what is left to the household, inside an edge that shows on white.
 */
export function segmentPaint(t: UiTheme, kind: SegmentKind): SegmentPaint {
  switch (kind) {
    case 'netto':
      return { texture: 'solid', fill: t.color.funke, outline: t.color.tinte2 }
    case 'steuern':
      return { texture: 'solid', fill: t.color.tinte2, outline: null }
    case 'sozialversicherung':
      return { texture: 'hatch', fill: t.color.tinte2, outline: t.color.tinte2 }
    case 'fahrtweg':
      return { texture: 'solid', fill: t.color.tinte, outline: null }
    case 'homeoffice':
      return { texture: 'solid', fill: t.color.tinte2, outline: null }
    case 'arbeitsmittel':
      return { texture: 'hatch', fill: t.color.tinte2, outline: t.color.tinte2 }
    case 'sonstiges':
      return { texture: 'open', fill: t.color.karte, outline: t.color.tinte2 }
    case 'summeLautBescheid':
      return { texture: 'cross', fill: t.color.tinte2, outline: t.color.tinte2 }
  }
}

/** A refund or back payment bar: ink in every year, the picked year the darkest. */
export function refundBarFill(t: UiTheme, picked: boolean): string {
  return picked ? t.color.tinte : t.color.tinte2
}

/** The two line textures, drawn once per SVG and referenced by id. */
function TexturePatterns({ t, hatchId, crossId }: { readonly t: UiTheme; readonly hatchId: string; readonly crossId: string }) {
  return (
    <>
      <Pattern id={hatchId} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <Rect width={5} height={5} fill={t.color.karte} />
        <Line x1={0} y1={0} x2={0} y2={5} stroke={t.color.tinte2} strokeWidth={2} />
      </Pattern>
      <Pattern id={crossId} width={5} height={5} patternUnits="userSpaceOnUse">
        <Rect width={5} height={5} fill={t.color.karte} />
        <Line x1={0} y1={0} x2={5} y2={5} stroke={t.color.tinte2} strokeWidth={1} />
        <Line x1={5} y1={0} x2={0} y2={5} stroke={t.color.tinte2} strokeWidth={1} />
      </Pattern>
    </>
  )
}

function textureFill(paint: SegmentPaint, hatchId: string, crossId: string): string {
  if (paint.texture === 'hatch') return `url(#${hatchId})`
  if (paint.texture === 'cross') return `url(#${crossId})`
  return paint.fill
}

const svgId = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '')

const SWATCH = 12

/** A segment's paint as a legend swatch: the same fill, texture and edge as in the plot. */
export function SegmentSwatch({ kind }: { readonly kind: SegmentKind }) {
  const t = useTheme()
  const id = svgId(useId())
  const paint = segmentPaint(t, kind)
  return (
    <Svg width={SWATCH} height={SWATCH} viewBox={`0 0 ${SWATCH} ${SWATCH}`} aria-hidden>
      <Defs>
        <TexturePatterns t={t} hatchId={`h${id}`} crossId={`c${id}`} />
      </Defs>
      <Rect x={0.5} y={0.5} width={SWATCH - 1} height={SWATCH - 1} rx={2} fill={textureFill(paint, `h${id}`, `c${id}`)} stroke={paint.outline ?? paint.fill} strokeWidth={1} />
    </Svg>
  )
}

/**
 * One key figure over the years (mock `chart()`), in react-native-svg: Bescheid values solid, estimates
 * dashed or hatched with their range as label, open years as a gap that says so. The year buttons sit
 * under the chart, so a year is picked by keyboard and screen reader alike; the data table behind the
 * chart carries every number.
 */
export function HistoryChart({ model, selectedYear, onSelectYear, accessibilityLabel, height, testID }: HistoryChartProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr, i18n } = useTranslation(APP_NS)
  const [width, setWidth] = useState(340)
  const id = svgId(useId())
  const patternId = `schraffur${id}`
  const crossId = `kreuz${id}`
  const n = Math.max(model.columns.length, 1)
  const x1 = width - RIGHT
  const y1 = height - BOTTOM
  const slotWidth = (x1 - X0) / n
  const barWidth = Math.min(44, slotWidth * 0.55)
  const slot = (i: number) => X0 + slotWidth * i
  const cx = (i: number) => slot(i) + slotWidth / 2
  const span = model.max - model.min || 1
  // A value beyond the axis (model.clipped) is drawn to the axis' edge; its label keeps the amount.
  const y = (v: number) => y1 - ((Math.min(model.max, Math.max(model.min, v)) - model.min) / span) * (y1 - Y0)
  const clippedYears = new Set(model.clipped ?? [])
  const base = y(Math.max(model.min, 0))
  const tickText = (v: number) => (model.unit === 'percent' ? `${formatNumberIn(i18n.language, v)}%` : v === 0 ? '0' : Math.abs(v) >= 1000 ? thousands(v, i18n.language) : formatNumberIn(i18n.language, v))

  const label = (i: number, yy: number, text: string, color = t.color.tinte, bold = false): ReactNode => (
    <SvgText x={cx(i)} y={yy} textAnchor="middle" fontSize={10} fontFamily={t.font.mono} {...(bold ? { fontWeight: t.weight.schwer } : {})} fill={color}>
      {text}
    </SvgText>
  )

  // An open year is a quiet word on the baseline, not a shape: an empty box read as a value.
  function gap(i: number, reason: GapReason): ReactNode {
    return label(i, base - 6, tr(GAP_LABEL[reason]), t.color.tinte2)
  }

  /**
   * A bar cut at the axis' edge: two slanted lines through it say that it goes on, and the amount stands on a
   * plate in the card's colour at the edge, where the label's usual place would lie outside the plot.
   */
  function cutMark(i: number, text: string, down: boolean): ReactNode {
    const edge = down ? y1 : Y0
    const dir = down ? -1 : 1
    const plateWidth = text.length * 6.2 + 8
    const plateY = down ? edge - 15 : edge + 1
    const breakY = edge + dir * 22
    return (
      <G>
        {[0, 5].map((offset) => (
          <Line key={offset} x1={cx(i) - barWidth / 2 - 3} x2={cx(i) + barWidth / 2 + 3} y1={breakY + offset + 3} y2={breakY + offset - 3} stroke={t.color.karte} strokeWidth={2.5} />
        ))}
        <Rect x={cx(i) - plateWidth / 2} y={plateY} width={plateWidth} height={14} rx={3} fill={t.color.karte} />
        {label(i, plateY + 11, text)}
      </G>
    )
  }

  function column(c: ChartColumn, i: number): ReactNode {
    const left = cx(i) - barWidth / 2
    if (clippedYears.has(c.year) && (c.kind === 'refund' || c.kind === 'range')) {
      const value = c.kind === 'refund' ? c.value : c.from
      const yv = y(value)
      return (
        <>
          <Rect x={left} y={Math.min(yv, base)} width={barWidth} height={Math.max(Math.abs(base - yv), 1.5)} {...(c.kind === 'refund' ? { fill: refundBarFill(t, c.year === selectedYear), rx: 2 } : { fill: `url(#${patternId})`, stroke: t.color.tinte2, strokeWidth: 1.5, strokeDasharray: '3 2' })} />
          {cutMark(i, c.label, value < 0)}
        </>
      )
    }
    switch (c.kind) {
      case 'gap':
        return gap(i, c.reason)
      case 'stack': {
        let top = base
        const rects = c.segments.map((seg) => {
          if (seg.value <= 0) return null
          const h = (seg.value / span) * (y1 - Y0)
          top -= h
          const paint = segmentPaint(t, seg.kind)
          return (
            <Rect
              key={seg.kind}
              x={left}
              y={top}
              width={barWidth}
              height={h}
              fill={textureFill(paint, patternId, crossId)}
              // A solid part is cut from its neighbour by a line in the card's colour; an estimate is dashed.
              stroke={c.estimated ? t.color.tinte2 : (paint.outline ?? t.color.karte)}
              strokeWidth={c.estimated ? 1.5 : 1}
              {...(c.estimated ? { strokeDasharray: '3 2' } : {})}
            />
          )
        })
        const lineY = c.line === null ? null : y(c.line)
        return (
          <>
            {rects}
            {lineY === null ? null : <Line x1={slot(i) + 4} x2={slot(i) + slotWidth - 4} y1={lineY} y2={lineY} stroke={t.color.tinte2} strokeWidth={1.5} strokeDasharray="4 3" />}
            {label(i, Math.min(top, lineY ?? top) - 6, c.label)}
          </>
        )
      }
      case 'range': {
        const yl = y(Math.min(c.from, c.to))
        const yh = y(Math.max(c.from, c.to))
        return (
          <>
            <Line x1={cx(i)} x2={cx(i)} y1={base} y2={yl} stroke={t.color.tinte2} strokeWidth={1.5} strokeDasharray="2 3" />
            <Rect x={left} y={yh} width={barWidth} height={Math.max(yl - yh, 3)} fill={`url(#${patternId})`} stroke={t.color.tinte2} strokeWidth={1.5} strokeDasharray="3 2" />
            {label(i, yh - 6, c.label)}
          </>
        )
      }
      case 'refund': {
        const yv = y(c.value)
        const barTop = Math.min(yv, base)
        const barHeight = Math.max(Math.abs(base - yv), 1.5)
        const yd = c.declared === null ? null : y(c.declared)
        const top = Math.min(barTop, yd ?? barTop)
        return (
          <>
            {yd !== null && c.declared !== null && c.declared > c.value ? (
              <Rect x={left} y={yd} width={barWidth} height={yv - yd} fill="none" stroke={t.color.tinte2} strokeWidth={1.5} strokeDasharray="3 2" />
            ) : null}
            <Rect x={left} y={barTop} width={barWidth} height={barHeight} fill={refundBarFill(t, c.year === selectedYear)} rx={2} />
            {/* A back payment is labelled under its bar: above the baseline it ran into the neighbouring years. */}
            {label(i, c.value < 0 ? yv + 13 : top - 6, c.label)}
            {c.cutLabel === null ? null : label(i, top - 18, c.cutLabel, t.color.tinte2, true)}
          </>
        )
      }
      case 'quote': {
        const exact = c.from === c.to
        return (
          <>
            {exact ? (
              <Circle cx={cx(i)} cy={y(c.from)} r={4.5} fill={t.color.tinte} />
            ) : (
              <Rect x={cx(i) - 7} y={y(c.to) - 3} width={14} height={y(c.from) - y(c.to) + 6} rx={4} fill={`url(#${patternId})`} stroke={t.color.tinte2} strokeWidth={1.5} />
            )}
            {label(i, exact ? y(c.from) + 18 : y(c.to) - 10, c.label)}
            {c.marginal === null ? null : (
              <>
                <Circle cx={cx(i)} cy={y(c.marginal)} r={3} fill={t.color.tinte2} />
                {label(i, y(c.marginal) - 8, `${Math.round(c.marginal)}%`, t.color.tinte2)}
              </>
            )}
          </>
        )
      }
    }
  }

  // The quote's lines: effective and marginal, only between years of the same Veranlagungsart.
  const lines: ReactNode[] = []
  if (model.metric === 'steuerquote') {
    const changeYears = new Set(model.filingTypeChanges.map((c) => c.year))
    model.columns.forEach((c, i) => {
      const prev = model.columns[i - 1]
      if (i === 0 || !prev || prev.kind !== 'quote' || c.kind !== 'quote' || changeYears.has(c.year)) return
      lines.push(
        <Line key={`q${c.year}`} x1={cx(i - 1)} y1={y((prev.from + prev.to) / 2)} x2={cx(i)} y2={y((c.from + c.to) / 2)} stroke={t.color.tinte} strokeWidth={2} {...(c.from !== c.to || prev.from !== prev.to ? { strokeDasharray: '4 3' } : {})} />,
      )
      if (prev.marginal !== null && c.marginal !== null) lines.push(<Line key={`m${c.year}`} x1={cx(i - 1)} y1={y(prev.marginal)} x2={cx(i)} y2={y(c.marginal)} stroke={t.color.tinte2} strokeWidth={1.5} />)
    })
  }

  // The overlay (ADR-0126 §3): a thin line through the points of consecutive columns, a dot at each point.
  const overlay = model.overlay ?? []
  const overlayMarks: ReactNode[] = []
  overlay.forEach((v, i) => {
    if (v === null) return
    const prev = i > 0 ? overlay[i - 1] : null
    if (prev !== null && prev !== undefined) overlayMarks.push(<Line key={`o${i}`} x1={cx(i - 1)} y1={y(prev)} x2={cx(i)} y2={y(v)} stroke={t.color.tinte} strokeWidth={1.5} />)
    overlayMarks.push(<Circle key={`op${i}`} cx={cx(i)} cy={y(v)} r={3} fill={t.color.karte} stroke={t.color.tinte} strokeWidth={1.5} />)
  })

  return (
    <View testID={testID}>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(Math.max(240, Math.round(e.nativeEvent.layout.width)))}>
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} accessibilityRole="image" accessibilityLabel={accessibilityLabel} testID={`${testID}-svg`}>
          <Defs>
            <TexturePatterns t={t} hatchId={patternId} crossId={crossId} />
          </Defs>
          {model.columns.some((item) => item.kind !== 'gap') && model.ticks.map((tick) => (
            <G key={`t${tick}`}>
              <Line x1={X0} x2={x1} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? t.color.tinte2 : t.color.linieWeich} strokeWidth={1} />
              <SvgText x={X0 - 5} y={y(tick) + 3} textAnchor="end" fontSize={10} fontFamily={t.font.mono} fill={t.color.tinte2}>
                {tickText(tick)}
              </SvgText>
            </G>
          ))}
          {model.columns.map((c, i) =>
            c.year === selectedYear ? <Rect key={`sel${c.year}`} x={slot(i) + 2} y={Y0 - 4} width={slotWidth - 4} height={y1 - Y0 + 8} rx={8} fill={t.color.linieWeich} opacity={0.5} /> : null,
          )}
          {model.filingTypeChanges.map((change) => {
            const i = model.columns.findIndex((c) => c.year === change.year)
            if (i <= 0) return null
            return (
              // The legend names the line; the words in the plot collided with the labels above the bars.
              <Line key={`w${change.year}`} x1={slot(i)} x2={slot(i)} y1={Y0 - 4} y2={y1} stroke={t.color.tinte2} strokeWidth={1.5} strokeDasharray="4 3" />
            )
          })}
          {lines}
          {model.columns.map((c, i) => (
            <G key={c.year}>{column(c, i)}</G>
          ))}
          {/* Over the bars: the line is read against them. */}
          {overlayMarks}
        </Svg>
      </View>
      <View style={[s.years, { paddingLeft: X0, paddingRight: RIGHT }]}>
        {model.columns.map((c) => {
          const active = c.year === selectedYear
          return (
            <Pressable
              key={c.year}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              aria-pressed={active}
              accessibilityLabel={tr('verlauf.chart.jahrWaehlen', { jahr: c.year })}
              onPress={() => onSelectYear(c.year)}
              style={s.yearButton}
              testID={`${testID}-jahr-${c.year}`}
            >
              <Text style={[s.yearText, active ? s.yearTextActive : null]}>{c.year}</Text>
            </Pressable>
          )
        })}
      </View>
      {clippedYears.size > 0 ? (
        <Text style={s.cutNote} testID={`${testID}-gekuerzt`}>
          {tr('verlauf.chart.gekuerzt')}
        </Text>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const years: ViewStyle = { flexDirection: 'row' }
  const yearButton: ViewStyle = { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 32, borderRadius: t.radius.s }
  const yearText: TextStyle = { ...t.type.meta, color: t.color.tinte2 }
  // The lime rule under the picked year is the chart's one accent (Graphit).
  const yearTextActive: TextStyle = { color: t.color.tinte, fontWeight: t.weight.schwer, borderBottomWidth: 3, borderBottomColor: t.color.funke }
  const cutNote: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s2 }
  return { years, yearButton, yearText, yearTextActive, cutNote }
}
