// How the cockpit looks: tiles, estimate, next step.
import { type ViewStyle, type TextStyle } from 'react-native'
import { type Breakpoint, type UiTheme } from '@steuereule/ui'

/** The longest figure that fits the hero size on a 375 px phone ("12.345 €"); a range is longer. */
const HERO_FIGURE_MAX_CHARS = 9

/** Whether a hero figure has to step down one type role to stay on one line. */
export function isLongHeroFigure(figure: string): boolean {
  return figure.length > HERO_FIGURE_MAX_CHARS
}

/** The longest approximate figure that fits the hero size beside the symbol on a 375 px phone ("ca. 600 €"). */
const HERO_MIDDLE_MAX_CHARS = 9

/** The details symbol's measures in px: on a phone it is no taller than the figure beside it. */
export function detailsBadgeSize(bp: Breakpoint) {
  return bp === 's' ? { ring: 32, icon: 16, width: 86, count: 22, pad: 8 } : { ring: 44, icon: 22, width: 98, count: 24, pad: 8 }
}

/** Whether the approximate figure has to step down one type role on a phone to stay on one line. */
export function isLongHeroMiddle(figure: string, bp: Breakpoint): boolean {
  return bp === 's' && figure.length > HERO_MIDDLE_MAX_CHARS
}

export function makeStyles(t: UiTheme, bp: Breakpoint = 'l') {
  const badge = detailsBadgeSize(bp)
  const screen: ViewStyle = { ...t.layout.overview.narrow, paddingHorizontal: t.space.s4, paddingTop: t.space.s3 }
  const wideScreen: ViewStyle = t.layout.overview.wide
  const column: ViewStyle = { width: '100%', maxWidth: 728, alignSelf: 'center' }
  const joinedHeader: ViewStyle = bp === 's'
    ? { backgroundColor: t.color.funke, marginHorizontal: -t.space.s4, paddingHorizontal: t.space.s4, marginTop: -t.space.s3, paddingTop: t.space.s3 }
    : { backgroundColor: t.color.funke, padding: t.space.s5, paddingBottom: t.space.s3, borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg }
  const joinedResult: ViewStyle = bp === 's'
    ? { marginHorizontal: -t.space.s4, borderRadius: 0, paddingTop: 0 }
    : { borderTopLeftRadius: 0, borderTopRightRadius: 0, paddingTop: 0 }
  const appbar: ViewStyle = {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
    gap: t.space.s2,
    paddingBottom: t.space.s3,
  }
  const appbarTitleRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: t.space.s2 }
  const appbarTitle: TextStyle = {
    ...t.type.cardTitle,
    color: t.color.tinte,
  }
  const progress: ViewStyle = { width: '100%', gap: t.space.s1, marginTop: t.space.s3 }
  const progressBar: ViewStyle = { flexDirection: 'row', gap: 4 }
  const progressSegment: ViewStyle = { flex: 1, height: 8, borderRadius: 4, backgroundColor: t.color.linieWeich }
  const progressSegmentDone: ViewStyle = { ...progressSegment, backgroundColor: t.color.ok }
  const progressText: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  const takeoverRow: ViewStyle = {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: t.space.s3,
    marginTop: t.space.s3,
  }
  const takeoverRowText: TextStyle = {
    flex: 1,
    flexWrap: 'wrap',
    ...t.type.small,
    color: t.color.tinte,
  }
  const heading: TextStyle = {
    ...t.type.title,
    color: t.color.tinte,
    marginBottom: t.space.s2,
    textAlign: 'center',
  }
  const help: TextStyle = {
    ...t.type.body,
    color: t.color.tinte2,
    marginBottom: t.space.s3,
    textAlign: 'center',
  }
  const cta: ViewStyle = { marginTop: t.space.s4 }
  const elsterHint: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s3 }
  // The card „Erklärung abgegeben?“ follows the last button; without the margin the two touch.
  const secondaryGrid: ViewStyle = { marginTop: t.space.s3, marginBottom: t.space.s4 }
  // Every symbol fills its cell, so the row lines up (#682).
  const secondaryGridItem: ViewStyle = {
    width: '100%',
    alignSelf: 'stretch',
    minHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.space.s1,
    paddingVertical: t.space.s3,
    paddingHorizontal: t.space.s1,
    borderRadius: t.radius.m,
    backgroundColor: t.color.karte,
    borderWidth: t.space.kontur,
    borderColor: t.color.linieWeich,
  }
  const secondaryGridLabel: TextStyle = { ...t.type.label, color: t.color.tinte, textAlign: 'center' }
  const churchNote: ViewStyle = { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: t.space.s1, minHeight: 44 }
  const churchNoteLabel: TextStyle = { ...t.type.small, color: t.color.tinte }
  const missingToggleText: TextStyle = {
    ...t.type.label,
    color: t.color.tinte,
  }
  const noticeStack: ViewStyle = { width: '100%', marginTop: t.space.s4, gap: t.space.s3 }
  // 44 px keeps the fold-outs a comfortable touch target.
  const noticeToggle: ViewStyle = { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }
  const incomeRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.s2, minHeight: 44 }
  const incomeLabel: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  /** The result sits on the page ground (Graphit): no panel, the figure carries the weight. */
  const hero: ViewStyle = { paddingVertical: t.space.s3, borderTopColor: t.color.linieWeich, borderTopWidth: t.space.kontur }
  const heroTop: ViewStyle = { flexDirection: 'row', alignItems: 'flex-start', gap: bp === 's' ? t.space.s1 : t.space.s2 }
  const heroTopFigure: ViewStyle = { flex: 1, minWidth: 0 }
  // A surface of its own, so the symbol reads as a button; wider than the 44 px a touch target needs.
  const detailsBadge: ViewStyle = {
    width: badge.width,
    minHeight: 44,
    alignItems: 'center',
    gap: bp === 's' ? 2 : t.space.s1,
    paddingVertical: badge.pad,
    borderRadius: t.radius.m,
    backgroundColor: t.color.karte,
    borderWidth: t.space.kontur,
    borderColor: t.color.linieWeich,
  }
  const detailsRing: ViewStyle = { width: badge.ring, height: badge.ring, alignItems: 'center', justifyContent: 'center' }
  const detailsRingSvg: ViewStyle = { position: 'absolute', top: 0, left: 0 }
  // The count sits on the ring's corner like a notification: the ink on the ground is the strongest contrast both modes have.
  const detailsCount: ViewStyle = {
    position: 'absolute',
    top: -4,
    right: -8,
    minWidth: badge.count,
    minHeight: badge.count,
    paddingHorizontal: t.space.s1,
    borderRadius: t.radius.pille,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.color.tinte,
    borderWidth: 2,
    borderColor: t.color.karte,
  }
  const detailsCountDone: ViewStyle = { ...detailsCount, backgroundColor: t.color.funke }
  const detailsCountText: TextStyle = { ...t.type.meta, fontWeight: t.weight.fett, color: t.color.grund, fontVariant: ['tabular-nums'] }
  // The lime is the same in both modes, so its ink is the dark one in both.
  const detailsCountDoneText: TextStyle = { ...detailsCountText, color: t.color.nacht }
  // Takes no room: it only separates the number from the word for whoever reads the text.
  const detailsGap: TextStyle = { position: 'absolute', left: 0, bottom: 0, ...t.type.meta }
  const detailsWord: TextStyle = { ...t.type.small, color: t.color.tinte, textAlign: 'center' }
  const emptyBlock: ViewStyle = { alignItems: 'center', paddingVertical: t.space.s6 }
  const heroLabel: TextStyle = {
    ...t.type.meta,
    color: t.color.tinte2,
    textTransform: 'uppercase',
    letterSpacing: 0.08 * t.size.xs,
    marginBottom: t.space.s2,
  }
  const heroValue: TextStyle = {
    ...t.type.hero,
    color: t.color.tinte,
    fontVariant: ['tabular-nums'],
  }
  /** A range ("1.420–1.560 €") is too long for the hero size on a phone; it steps down one role. */
  const heroValueLong: TextStyle = { ...heroValue, ...(bp === 's' ? t.type.headline : t.type.title) }
  /** The refund headline's label, in normal case so the label and figure read as one sentence. */
  const refundLabel: TextStyle = { ...heroLabel, ...t.type.metaLarge, textTransform: 'none', letterSpacing: 0 }
  /** The income once the refund leads the hero (UX review H1): still visible, no longer the headline. */
  const heroValueSmall: TextStyle = {
    ...t.type.cardTitle,
    color: t.color.tinte,
    fontVariant: ['tabular-nums'],
  }
  /** The range under the big approximate figure: what the figure is the middle of. */
  const heroRange: TextStyle = { ...t.type.cardTitle, color: t.color.tinte2, fontVariant: ['tabular-nums'], marginTop: t.space.s1 }
  const effectLine: TextStyle = {
    ...t.type.label,
    color: t.color.tinte2,
    marginTop: t.space.s2,
  }
  const heroDivider: ViewStyle = { height: 1, backgroundColor: t.color.linieWeich, marginVertical: t.space.s3 }
  const openItems: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
    marginTop: t.space.s2,
    marginBottom: t.space.s3,
  }
  const openItemCount: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
    marginTop: t.space.s2,
  }
  // 44 px keeps each missing detail a comfortable touch target.
  const missingEstimateRow: ViewStyle = { minHeight: 44, justifyContent: 'center' }
  const refundLater: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
    marginTop: t.space.s2,
  }
  const missingEstimateText: TextStyle = { ...t.type.small, color: t.color.tinte, textDecorationLine: 'underline' }
  const gatedHeading: TextStyle = {
    ...t.type.subhead,
    color: t.color.tinte,
    marginBottom: t.space.s2,
  }
  const gatedBody: TextStyle = {
    ...t.type.body,
    color: t.color.tinte,
    marginBottom: t.space.s2,
  }
  const euleBannerCard: ViewStyle = {
    marginBottom: t.space.s4,
  }
  const euleBannerRow: ViewStyle = {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: t.space.s3,
  }
  const euleBannerCopy: ViewStyle = {
    flex: 1,
    gap: 4,
  }
  const euleBannerTitle: TextStyle = {
    fontFamily: t.font.display,
    fontWeight: t.weight.schwer,
    fontSize: t.size.m,
    color: t.color.tinte,
  }
  const euleBannerEffect: TextStyle = {
    fontFamily: t.font.display,
    fontWeight: t.weight.fett,
    fontSize: t.size.s,
    color: t.color.ok,
  }
  const euleBannerProvenance: TextStyle = {
    fontFamily: t.font.text,
    fontWeight: t.weight.fett,
    fontSize: t.size.xs,
    color: t.color.kiTinte,
  }
  const euleBannerDismissBtn: ViewStyle = {
    paddingHorizontal: t.space.s2,
    paddingVertical: 4,
  }
  const euleBannerDismissText: TextStyle = {
    fontFamily: t.font.text,
    fontWeight: t.weight.fett,
    fontSize: t.size.xs,
    color: t.color.tinte2,
  }
  // K2: the running year's prepare mode — calm, a frame and plain ink, no signal colour.
  const runningYearNotice: ViewStyle = {
    borderWidth: 1,
    borderColor: t.color.linie,
    paddingHorizontal: t.space.s3,
    paddingVertical: t.space.s2,
    marginBottom: t.space.s3,
  }
  const runningYearText: TextStyle = { ...t.type.small, color: t.color.tinte }

  return { progress, progressBar, progressSegment, progressSegmentDone, progressText, runningYearNotice, runningYearText, screen, column, joinedHeader, joinedResult, wideScreen, appbar, appbarTitleReihe: appbarTitleRow, appbarTitle, uebernahmeZeile: takeoverRow, uebernahmeZeileText: takeoverRowText, heading, help, cta, elsterHint, secondaryGrid, secondaryGridItem, secondaryGridLabel, churchNote, churchNoteLabel, missingToggleText, heroTop, heroTopFigure, detailsBadge, detailsRing, detailsRingSvg, detailsWord, detailsGap, detailsCount, detailsCountDone, detailsCountText, detailsCountDoneText, noticeStack, noticeToggle, incomeRow, incomeLabel, hero, emptyBlock, heroLabel, refundLabel, heroValue, heroValueLong, heroValueSmall, heroRange, effectLine, heroDivider, openItems, offenePosten: openItemCount, refundLater, missingEstimateRow, missingEstimateText, gatedHeading, gatedBody, euleBannerCard, euleBannerRow, euleBannerCopy, euleBannerTitle, euleBannerEffect, euleBannerProvenance, euleBannerDismissBtn, euleBannerDismissText }
}

export const COCKPIT_LAYOUT = {
  startMaxWidth: 560,
  nextButtonWidth: 180,
  yearMenuWidth: 196,
  yearRowMinHeight: 48,
  yearTriggerMinHeight: 44,
} as const
