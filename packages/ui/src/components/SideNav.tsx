import { type ReactNode } from 'react'
import { Pressable, ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { hapticSelection } from '../lib/haptics'
import { scrim, useTheme } from '../theme/useTheme'
import { TabBadge, tabName } from './TabBadge'
import type { TabItem } from './TabBar'

/** The rail's width; a screen next to it keeps this much free on its left. */
export const SIDE_NAV_WIDTH = 240
/** The compact rail of a tablet-wide window: icon over label, no brand name. */
export const SIDE_NAV_COMPACT_WIDTH = 84

/** How much room the rail takes in the given form; a left safe-area inset (a notch) adds to it. */
export function sideNavWidth(compact: boolean, leftInset = 0): number {
  return (compact ? SIDE_NAV_COMPACT_WIDTH : SIDE_NAV_WIDTH) + leftInset
}

/** The part of the safe area a rail on the left edge touches. */
export interface SideNavInsets {
  readonly top: number
  readonly bottom: number
  readonly left: number
}

const NO_INSETS: SideNavInsets = { top: 0, bottom: 0, left: 0 }

const ROW_HEIGHT = 44
const COMPACT_ROW_HEIGHT = 56
const COMPACT_LABEL_SIZE = 11

export interface SideNavProps {
  readonly tabs: readonly TabItem[]
  readonly active: string
  readonly onChange: (id: string) => void
  /** The brand at the top of the rail. */
  readonly header?: ReactNode
  /** Tablet form: a narrow rail with the icon over its label. */
  readonly compact?: boolean
  /** The safe area; the rail keeps its content clear of it. */
  readonly insets?: SideNavInsets
  /** A dialog lies over the screen: the rail keeps its place under the same veil and takes no input. */
  readonly covered?: boolean
  readonly testID?: string
}

/**
 * The app's navigation on a desktop-wide window (Graphit): the same tabs as the floating bar, as a
 * rail down the left edge. Same roles as the bar (`tablist` / `tab`), so a test or a screen reader
 * finds "Verlauf" the same way at every width. On a tablet-wide window it is `compact`: narrow,
 * icon over label. No lime here: the picked row is a quiet surface,
 * the accent stays with the screen's action. The tabs scroll under the brand when the window is
 * lower than the rail (a phone on its side is tablet-wide and about 340 px high).
 */
export function SideNav({ tabs, active, onChange, header, compact = false, insets = NO_INSETS, covered = false, testID }: SideNavProps) {
  const t = useTheme()
  const s = makeStyles(t, compact, insets)
  return (
    <View style={[s.rail, covered ? s.railCovered : null]} testID={testID} aria-hidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
      {header === undefined ? null : <View style={s.header}>{header}</View>}
      <ScrollView style={s.scroller} showsVerticalScrollIndicator={false} {...(testID === undefined ? {} : { testID: `${testID}-liste` })}>
        <View style={s.list} accessibilityRole="tablist" role="tablist" aria-orientation="vertical">
          {tabs.map((tab) => {
            const on = tab.id === active
            return (
              <Pressable
                key={tab.id}
                tabIndex={covered ? -1 : 0}
                onPress={() => {
                  if (!on) void hapticSelection()
                  onChange(tab.id)
                }}
                accessibilityRole="tab"
                aria-label={tabName(tab.label, tab.badge)}
                accessibilityState={{ selected: on }}
                aria-selected={on}
                aria-current={on ? 'page' : undefined}
                style={[s.row, on ? s.rowOn : null]}
              >
                {tab.icon}
                <Text style={[s.label, on ? s.labelOn : null]}>{tab.label}</Text>
                {tab.badge === undefined ? null : <TabBadge inline={!compact} />}
              </Pressable>
            )
          })}
        </View>
      </ScrollView>
      {covered ? <View style={s.veil} /> : null}
    </View>
  )
}

function makeStyles(t: ReturnType<typeof useTheme>, compact: boolean, insets: SideNavInsets) {
  const rail: ViewStyle = {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: sideNavWidth(compact, insets.left),
    zIndex: 10,
    backgroundColor: t.color.grund,
    borderRightWidth: t.space.kontur,
    borderRightColor: t.color.linieWeich,
    paddingRight: compact ? t.space.s2 : t.space.s4,
    paddingLeft: (compact ? t.space.s2 : t.space.s4) + insets.left,
    paddingTop: t.space.s5 + insets.top,
    paddingBottom: t.space.s4 + insets.bottom,
  }
  const railCovered: ViewStyle = { pointerEvents: 'none' }
  const veil: ViewStyle = { position: 'absolute', top: 0, right: -t.space.kontur, bottom: 0, left: 0, ...scrim(t) }
  const scroller: ViewStyle = { flex: 1 }
  const header: ViewStyle = compact ? { alignItems: 'center', paddingBottom: t.space.s5 } : { paddingHorizontal: t.space.s3, paddingBottom: t.space.s5 }
  const list: ViewStyle = { gap: t.space.s1 }
  const row: ViewStyle = compact
    ? { minHeight: COMPACT_ROW_HEIGHT, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: t.radius.s }
    : { minHeight: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: t.space.s3, paddingHorizontal: t.space.s3, borderRadius: t.radius.s }
  const rowOn: ViewStyle = { backgroundColor: t.color.linieWeich }
  const label: TextStyle = { fontFamily: t.font.text, fontSize: compact ? COMPACT_LABEL_SIZE : t.size.m, fontWeight: t.weight.normal, color: t.color.tinte2 }
  const labelOn: TextStyle = { color: t.color.tinte, fontWeight: t.weight.halb }
  return { rail, railCovered, veil, header, scroller, list, row, rowOn, label, labelOn }
}
