// How the conversation looks: bubbles, cards, notices, the composer dock.
import { type TextStyle, type ViewStyle } from 'react-native'
import { type UiTheme, controlLine } from '@steuereule/ui'
import { CHAT_COLUMN_MAX_WIDTH } from './AdvisorChatHelpers'

export function makeStyles(t: UiTheme) {
  return { ...messageStyles(t), ...proposalStyles(t), ...composerStyles(t) }
}

function messageStyles(t: UiTheme) {
  return {
    container: {
      marginTop: t.space.s2,
      marginBottom: t.space.s4,
    } as ViewStyle,
    chatHeader: {
      marginBottom: t.space.s3,
    } as ViewStyle,
    sender: {
      marginBottom: t.space.s2,
    } as ViewStyle,
    heading: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.xl,
      color: t.color.tinte,
      marginBottom: t.space.s1,
    } as TextStyle,
    help: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte2,
      lineHeight: 21,
    } as TextStyle,
    quickChipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.space.s2,
      marginBottom: t.space.s4,
    } as ViewStyle,
    // The way in stands out from the quick starts beside it.
    openingChip: { borderColor: t.color.tinte, borderWidth: 1.5 } as ViewStyle,
    quickChipButton: {
      // A long chip wraps inside the column instead of running past the edge of a phone.
      maxWidth: '100%',
      flexShrink: 1,
      paddingVertical: t.space.s2,
      paddingHorizontal: t.space.s3,
      borderRadius: t.radius.pille,
      backgroundColor: t.color.flaeche,
      borderWidth: 1,
      borderColor: t.color.linie,
    } as ViewStyle,
    quickChipText: {
      flexShrink: 1,
      textAlign: 'center',
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    messagesList: {
      gap: t.space.s3,
      marginBottom: t.space.s4,
    } as ViewStyle,
    userBubble: {
      alignSelf: 'flex-end',
      maxWidth: '85%',
      backgroundColor: t.color.tinte,
      paddingVertical: t.space.s3,
      paddingHorizontal: t.space.s4,
      borderRadius: t.radius.m,
    } as ViewStyle,
    userBubbleText: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.grund,
    } as TextStyle,
    // Under the user's own bubble, on its side: what the strike-through in it means.
    maskedNote: { ...t.type.small, color: t.color.tinte2, alignSelf: 'flex-end', maxWidth: '85%', textAlign: 'right' } as TextStyle,
    assistantBubble: {
      padding: t.space.s4,
      borderRadius: t.radius.m,
      backgroundColor: t.color.karte,
      borderWidth: 1,
      borderColor: t.color.linieWeich,
    } as ViewStyle,
    assistantBubbleHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: t.space.s2,
    } as ViewStyle,
    assistantText: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte,
      lineHeight: 22,
    } as TextStyle,
    inlineLawChip: {
      backgroundColor: t.color.linieWeich,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: t.radius.s,
      marginHorizontal: 2,
    } as ViewStyle,
    inlineLawChipText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    sourcesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.space.s2,
      marginTop: t.space.s3,
    } as ViewStyle,
    sourcePill: {
      alignSelf: 'flex-start',
      backgroundColor: t.color.linieWeich,
      paddingHorizontal: t.space.s2,
      paddingVertical: 4,
      borderRadius: t.radius.s,
      marginTop: t.space.s2,
    } as ViewStyle,
    sourcePillText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.xs,
      color: t.color.tinte,
    } as TextStyle,
    choicesContainer: {
      marginTop: t.space.s3,
      paddingTop: t.space.s3,
      borderTopWidth: 1,
      borderTopColor: t.color.linie,
    } as ViewStyle,
    choicesCaption: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte2,
      marginBottom: t.space.s2,
    } as TextStyle,
    choicesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.space.s2,
    } as ViewStyle,
    choicePill: {
      // A long answer wraps inside the bubble instead of running past its edge on a phone.
      maxWidth: '100%',
      paddingVertical: t.space.s2,
      paddingHorizontal: t.space.s3,
      borderRadius: t.radius.pille,
      backgroundColor: t.color.flaeche,
      borderWidth: 1,
      borderColor: t.color.linie,
    } as ViewStyle,
    choicePillText: {
      flexShrink: 1,
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    notStagedBox: {
      marginTop: t.space.s3,
      padding: t.space.s3,
      borderRadius: t.radius.m,
      // A hint, not an error: the quiet ground with the warn rule on its edge.
      backgroundColor: t.color.warnWeich,
      borderLeftWidth: 3,
      borderLeftColor: t.color.warn,
      gap: t.space.s1,
    } as ViewStyle,
    notStagedItem: {
      gap: t.space.s2,
      alignItems: 'flex-start',
    } as ViewStyle,
    notStagedTitle: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    notStagedLine: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
  }
}

function proposalStyles(t: UiTheme) {
  return {
    actionCard: {
      marginTop: t.space.s3,
      padding: t.space.s4,
      borderRadius: t.radius.m,
      backgroundColor: t.color.karte,
      borderWidth: 1.5,
      borderColor: t.color.linie,
    } as ViewStyle,
    actionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: t.space.s2,
      marginBottom: t.space.s2,
    } as ViewStyle,
    actionLabel: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    actionDeltaBadge: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.m,
      color: t.color.ok,
    } as TextStyle,
    pauschbetragBadge: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.xs,
      color: t.color.tinte2,
      backgroundColor: t.color.grund,
      paddingHorizontal: t.space.s2,
      paddingVertical: 2,
      borderRadius: t.radius.s,
    } as TextStyle,
    receiptLinkedBadge: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.xs,
      color: t.color.tinte,
      marginBottom: t.space.s2,
    } as TextStyle,
    diffBox: {
      backgroundColor: t.color.karte,
      borderWidth: t.space.kontur,
      borderColor: t.color.linieWeich,
      borderRadius: t.radius.s,
      padding: t.space.s3,
      marginBottom: t.space.s2,
      gap: 4,
    } as ViewStyle,
    diffRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
    } as ViewStyle,
    diffCaption: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    diffValues: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    diffNewValue: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      color: t.color.tinte,
    } as TextStyle,
    actionReason: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
      marginTop: t.space.s1,
    } as TextStyle,
    actionFooter: {
      marginTop: t.space.s3,
    } as ViewStyle,
    appliedRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: t.space.s2,
    } as ViewStyle,
    appliedBadge: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.ok,
    } as TextStyle,
    undoButton: {
      paddingVertical: t.space.s1,
      paddingHorizontal: t.space.s2,
      borderRadius: t.radius.s,
      borderWidth: 1,
      borderColor: t.color.linie,
      backgroundColor: t.color.flaeche,
    } as ViewStyle,
    undoButtonText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    mutedStatusBadge: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    inspectMaskBtn: {
      marginTop: t.space.s2,
      alignSelf: 'flex-start',
      paddingVertical: t.space.s1,
      paddingHorizontal: t.space.s2,
      borderRadius: t.radius.s,
      borderWidth: 1,
      borderColor: t.color.linie,
      backgroundColor: t.color.flaeche,
    } as ViewStyle,
    inspectMaskText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    twoPathsContainer: {
      marginTop: t.space.s3,
      gap: t.space.s2,
    } as ViewStyle,
    twoPathsTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    maxPathWrapper: {
      marginTop: t.space.s2,
    } as ViewStyle,
    evidenceHintText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.warn,
      marginBottom: 4,
    } as TextStyle,
    streamStepText: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
      marginTop: 4,
    } as TextStyle,
    errorBox: {
      padding: t.space.s3,
      borderRadius: t.radius.m,
      backgroundColor: t.color.fehlerWeich,
      borderWidth: 1,
      borderColor: t.color.fehler,
      marginBottom: t.space.s3,
    } as ViewStyle,
    errorText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.fehler,
    } as TextStyle,
    certificateOwnerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 } as ViewStyle,
    receiptPanel: {
      padding: t.space.s3,
      gap: t.space.s2,
      borderColor: t.color.linieWeich,
      marginBottom: t.space.s3,
    } as ViewStyle,
    receiptActionsRow: {
      flexDirection: 'row',
      gap: t.space.s2,
    } as ViewStyle,
  }
}

function composerStyles(t: UiTheme) {
  return {
    lawModal: {
      padding: t.space.s4,
      borderRadius: t.radius.m,
      backgroundColor: t.color.karte,
      borderWidth: 2,
      borderColor: t.color.tinte,
      marginBottom: t.space.s4,
    } as ViewStyle,
    lawModalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: t.space.s2,
    } as ViewStyle,
    lawModalParagraph: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.l,
      color: t.color.tinte,
    } as TextStyle,
    lawModalTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    lawModalCloseBtn: {
      padding: t.space.s1,
    } as ViewStyle,
    lawModalCloseText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    lawModalSummary: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte,
      lineHeight: 21,
      marginBottom: t.space.s3,
    } as TextStyle,
    lawModalFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderTopWidth: 1,
      borderTopColor: t.color.linie,
      paddingTop: t.space.s2,
    } as ViewStyle,
    lawModalDate: {
      fontFamily: t.font.text,
      fontSize: t.size.xs,
      color: t.color.tinte2,
    } as TextStyle,
    lawModalLink: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.s2,
    } as ViewStyle,
    inputRowCompact: {
      gap: t.space.s1,
    } as ViewStyle,
    composer: { flex: 1 } as ViewStyle,
    quickChipsRowCentered: { justifyContent: 'center' } as ViewStyle,
    pageRoot: { flex: 1, minHeight: 0 } as ViewStyle,
    pageScroll: { flex: 1 } as ViewStyle,
    pageScrollContent: { paddingHorizontal: t.space.s4, paddingTop: t.space.s4, paddingBottom: t.space.s3, flexGrow: 1 } as ViewStyle,
    pageColumn: { width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH, alignSelf: 'center' } as ViewStyle,
    pageComposerDock: {
      paddingHorizontal: t.space.s4,
      paddingTop: t.space.s2,
      paddingBottom: t.space.s3,
      backgroundColor: t.color.grund,
      borderTopWidth: 1,
      borderTopColor: t.color.linieWeich,
    } as ViewStyle,
    emptyState: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: t.space.s3, marginBottom: t.space.s5 } as ViewStyle,
    emptyTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size['2xl'],
      letterSpacing: -0.6,
      color: t.color.tinte,
      textAlign: 'center',
      flexShrink: 1,
    } as TextStyle,
    pageScrollEmpty: { justifyContent: 'center' } as ViewStyle,
    emptyColumn: { paddingVertical: t.space.s6 } as ViewStyle,
    emptyComposer: { marginBottom: t.space.s4 } as ViewStyle,
    quickChipMore: { minHeight: 36, justifyContent: 'center', paddingHorizontal: t.space.s3 } as ViewStyle,
    quickChipMoreText: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: t.size.s, color: t.color.tinte2 } as TextStyle,
    situationSlot: { flexGrow: 1, flexShrink: 1, minWidth: 0, alignItems: 'flex-start' } as ViewStyle,
    footnote: { fontFamily: t.font.text, fontSize: t.size.s, color: t.color.tinte2, textAlign: 'center', paddingBottom: t.space.s2 } as TextStyle,
    userTurn: { alignItems: 'flex-end' } as ViewStyle,
    messageAction: { paddingVertical: 2 } as ViewStyle,
    // The same spot as the thumbs beside it.
    messageSymbol: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.pille } as ViewStyle,
    messageActions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, alignItems: 'center', marginTop: t.space.s2 } as ViewStyle,
    legalToggle: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: t.space.s1, minHeight: 32, paddingHorizontal: t.space.s2 } as ViewStyle,
    legalToggleText: { fontFamily: t.font.text, fontSize: t.size.s, color: t.color.tinte2 } as TextStyle,
    messageActionText: { fontFamily: t.font.text, fontSize: t.size.s, color: t.color.tinte2, fontWeight: t.weight.fett } as TextStyle,
    // Wraps in a narrow chat (beside the project list and the workbench): a row that ran on slid its last
    // switches under the workbench, out of reach (design audit #682).
    switchRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: t.space.s2, marginBottom: t.space.s1 } as ViewStyle,
    editBanner: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: t.space.s1 } as ViewStyle,
    srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as TextStyle,
    abortedBadge: {
      fontFamily: t.font.text,
      fontSize: t.size.xs,
      color: t.color.tinte2,
      marginLeft: t.space.s2,
    } as TextStyle,
    attachButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
    attachButtonText: {
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    textInput: {
      flex: 1,
      backgroundColor: t.color.karte,
      borderWidth: 1,
      borderColor: controlLine(t),
      borderRadius: t.radius.m,
      paddingHorizontal: t.space.s3,
      paddingVertical: t.space.s3,
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
  }
}
