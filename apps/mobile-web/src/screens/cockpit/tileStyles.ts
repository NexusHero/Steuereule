import type { TextStyle, ViewStyle } from 'react-native'
import type { UiTheme } from '@steuereule/ui'

/** Styles of a Cockpit tile card and its status pill, shared by the user's tiles and the partner's. */
export function tileStyles(t: UiTheme) {
  const grid: ViewStyle = {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.space.s3,
    width: '100%',
  }
  const tileWrapNarrow: ViewStyle = { width: '100%' }
  // The grid (EvenGrid) sets the width of a cell; the tile fills it.
  const tileWrapWide: ViewStyle = { width: '100%' }
  // Tiles sit flat on the ground — the screen's one hard shadow belongs to its primary action.
  const card: ViewStyle = {
    marginBottom: 0,
    borderWidth: t.space.kontur,
    // A tile is found by its surface and its title; its edge only finishes it, like every other card.
    borderColor: t.color.linieWeich,
  }
  // One frame for every tappable tile and row list of the Cockpit, as above. Another frame on some
  // tiles only made two border systems side by side (design audit #682).
  const cardDone: ViewStyle = {
    paddingVertical: t.space.s3,
    paddingHorizontal: t.space.s4,
    opacity: 0.92,
  }
  const cardActive: ViewStyle = {}
  const tileHeaderRow: ViewStyle = {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: t.space.s2,
    marginBottom: t.space.s1,
  }
  const title: TextStyle = {
    ...t.type.cardTitle,
    color: t.color.tinte,
    flex: 1,
    flexShrink: 1,
  }
  const titleDone: TextStyle = {
    ...t.type.itemTitle,
    color: t.color.tinte,
  }
  const statusPillBase: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: t.space.s2,
    paddingVertical: 2,
    borderRadius: t.radius.pille,
  }
  const statusPillDone: ViewStyle = { ...statusPillBase, backgroundColor: t.color.okWeich }
  const statusPillOpen: ViewStyle = { ...statusPillBase, backgroundColor: t.color.funkeWeich }
  // The open mark alone: a round spot, no word.
  const statusDotOpen: ViewStyle = { width: 24, height: 24, borderRadius: t.radius.pille, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.funkeWeich }
  const statusBase: TextStyle = { ...t.type.label }
  const statusOpen: TextStyle = { ...statusBase, color: t.color.tinte }
  const statusDone: TextStyle = { ...statusBase, color: t.color.ok }

  return {
    grid,
    tileWrapNarrow,
    tileWrapWide,
    card,
    cardDone,
    cardActive,
    tileHeaderRow,
    title,
    titleDone,
    statusPillBase,
    statusPillDone,
    statusPillOpen,
    statusDotOpen,
    statusBase,
    statusOpen,
    statusDone,
  }
}
