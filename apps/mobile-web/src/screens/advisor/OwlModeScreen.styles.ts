// How the owl screen looks: top-level layout, workbench, sheets.
import { type TextStyle, type ViewStyle } from 'react-native'
import { WIDE_CONTENT_MAX_WIDTH, type UiTheme, controlLine } from '@steuereule/ui'

export function makeStyles(t: UiTheme) {
  return { ...workspaceStyles(t), ...overviewStyles(t) }
}

function workspaceStyles(t: UiTheme) {
  return {
    root: { flex: 1, minHeight: 0, backgroundColor: t.color.grund } as ViewStyle,
    body: { flex: 1, minHeight: 0, flexDirection: 'row' } as ViewStyle,
    chatMain: { flex: 1, minWidth: 0, minHeight: 0 } as ViewStyle,
    projectSidebar: {
      flexGrow: 0,
      flexShrink: 0,
      // The width comes from the screen (the user drags the line next to it); the line is the handle.
      flexBasis: 260,
      backgroundColor: t.color.grund,
    } as ViewStyle,
    projectSidebarContent: { paddingHorizontal: t.space.s2, paddingVertical: t.space.s3 } as ViewStyle,
    projectPanel: { gap: t.space.s2 } as ViewStyle,
    situationDialog: { gap: t.space.s5, paddingHorizontal: t.space.s4, paddingBottom: t.space.s4 } as ViewStyle,
    sidePanel: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 400,
      // Quiet: the workbench is at the side of the conversation, not its stage.
      backgroundColor: t.color.grund,
    } as ViewStyle,
    sidePanelContent: { padding: t.space.s4 } as ViewStyle,
    panelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: t.space.s3 } as ViewStyle,
    panelTitle: { fontFamily: t.font.display, fontWeight: t.weight.fett, fontSize: t.size.m, color: t.color.tinte } as TextStyle,
    sheetBody: { gap: t.space.s3, paddingHorizontal: t.space.s4, paddingBottom: t.space.s4 } as ViewStyle,
    sheetTitle: { fontFamily: t.font.display, fontWeight: t.weight.fett, fontSize: t.size.m, color: t.color.tinte } as TextStyle,
    clearCard: { gap: t.space.s2 } as ViewStyle,
    clearTitle: { fontFamily: t.font.text, fontWeight: t.weight.fett, fontSize: t.size.s, color: t.color.tinte } as TextStyle,
    toolbarToggleBtn: {
      paddingHorizontal: t.space.s3,
      paddingVertical: t.space.s2,
      borderRadius: t.radius.pille,
      backgroundColor: t.color.karte,
      borderWidth: 1.5,
      borderColor: controlLine(t),
    } as ViewStyle,
    toolbarToggleText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    guestCard: {
      marginTop: t.space.s3,
      gap: t.space.s3,
    } as ViewStyle,
    guestTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.xl,
      color: t.color.tinte,
    } as TextStyle,
    guestBody: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte2,
      lineHeight: 22,
    } as TextStyle,
    guestActions: {
      gap: t.space.s2,
      marginTop: t.space.s2,
    } as ViewStyle,
    inlineMaskWrap: {
      gap: t.space.s3,
      marginBottom: t.space.s4,
    } as ViewStyle,
    backToStageBtn: {
      alignSelf: 'flex-start',
      paddingHorizontal: t.space.s3,
      paddingVertical: t.space.s2,
      borderRadius: t.radius.s,
      backgroundColor: t.color.karte,
      borderWidth: 1,
      borderColor: t.color.linieWeich,
    } as ViewStyle,
    backToStageText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    inlineMaskFocusBanner: {
      paddingHorizontal: t.space.s3,
      paddingVertical: t.space.s2,
      borderRadius: t.radius.s,
      backgroundColor: t.color.karte,
      borderWidth: 1,
      borderColor: t.color.linie,
    } as ViewStyle,
    inlineMaskFocusText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    manualNoticeCard: {
      borderColor: t.color.warn,
      backgroundColor: t.color.warnWeich,
    } as ViewStyle,
    manualNoticeText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    receiptResultCard: {
      marginBottom: t.space.s4,
      gap: t.space.s2,
    } as ViewStyle,
    conflictCard: {
      borderColor: t.color.warn,
      backgroundColor: t.color.warnWeich,
      marginBottom: t.space.s4,
      gap: t.space.s2,
    } as ViewStyle,
    conflictTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    conflictText: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
    conflictActions: {
      flexDirection: 'row',
      gap: t.space.s2,
      marginTop: t.space.s2,
    } as ViewStyle,
    draftStageCard: {
      marginBottom: t.space.s4,
      gap: t.space.s3,
    } as ViewStyle,
    draftSectionTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.l,
      color: t.color.tinte,
    } as TextStyle,
    draftList: {
      gap: t.space.s2,
    } as ViewStyle,
    draftRowCard: {
      backgroundColor: t.color.karte,
      borderRadius: t.radius.s,
      padding: t.space.s3,
      borderWidth: 1,
      borderColor: t.color.linieWeich,
      gap: 4,
    } as ViewStyle,
    draftSelection: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.space.s2 } as ViewStyle,
    draftCheckbox: {
      width: 20, height: 20, borderWidth: 2, borderRadius: 4, borderColor: t.color.tinte,
      alignItems: 'center', justifyContent: 'center',
    } as ViewStyle,
    draftChecked: { backgroundColor: t.color.tinte } as ViewStyle,
    draftTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: t.space.s2,
    } as ViewStyle,
    draftTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
      flexShrink: 1,
    } as TextStyle,
    draftDelta: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size.s,
      color: t.color.ok,
    } as TextStyle,
    draftMutedBadge: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.xs,
      color: t.color.tinte2,
    } as TextStyle,
    draftProvenance: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    draftDiff: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    inspectMaskLink: {
      alignSelf: 'flex-start',
      marginTop: 4,
      paddingVertical: 4,
    } as ViewStyle,
    inspectMaskLinkText: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
    } as TextStyle,
  }
}

function overviewStyles(t: UiTheme) {
  const kiColor = t.color.tinte
  const kiBg = t.color.karte

  return {
    hero: { flexDirection: 'row', alignItems: 'center', gap: t.space.s4, marginBottom: t.space.s5 } as ViewStyle,
    heroCopy: { flex: 1, flexShrink: 1 } as ViewStyle,
    heroTitle: {
      fontFamily: t.font.display,
      fontWeight: t.weight.schwer,
      fontSize: t.size['2xl'],
      color: t.color.tinte,
      marginBottom: t.space.s1,
    } as TextStyle,
    privacyBadge: {
      alignSelf: 'flex-start',
      backgroundColor: t.color.karte,
      borderRadius: t.radius.s,
      paddingHorizontal: t.space.s2,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: t.color.linie,
    } as ViewStyle,
    privacyBadgeText: {
      fontFamily: t.font.text,
      fontSize: t.size.xs,
      color: t.color.tinte2,
    } as TextStyle,
    screen: {
      backgroundColor: t.color.grund,
      paddingHorizontal: t.space.s5,
      paddingVertical: t.space.s6,
      minHeight: '100%',
      maxWidth: 460,
      width: '100%',
      alignSelf: 'center',
    } as ViewStyle,
    wideScreen: {
      backgroundColor: t.color.grund,
      paddingHorizontal: t.space.s5,
      paddingVertical: t.space.s6,
      maxWidth: WIDE_CONTENT_MAX_WIDTH,
      alignSelf: 'center',
      width: '100%',
      minHeight: '100%',
    } as ViewStyle,
    headerRow: {
      marginBottom: t.space.s4,
    } as ViewStyle,
    help: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte2,
      marginBottom: t.space.s2,
    } as TextStyle,
    sender: {
      marginBottom: t.space.s3,
    } as ViewStyle,
    emptyCard: {
      padding: t.space.s5,
      borderRadius: t.radius.m,
      backgroundColor: t.color.karte,
      borderWidth: t.space.kontur,
      borderColor: t.color.linieWeich,
      alignItems: 'center',
      marginVertical: t.space.s4,
    } as ViewStyle,
    emptyTitle: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
      marginBottom: t.space.s2,
      textAlign: 'center',
    } as TextStyle,
    emptyHelp: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte2,
      textAlign: 'center',
      marginBottom: t.space.s4,
    } as TextStyle,
    rechtsstand: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    counter: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
      marginBottom: t.space.s2,
    } as TextStyle,
    kiCard: {
      padding: t.space.s5,
      borderRadius: t.radius.m,
      backgroundColor: kiBg,
      borderWidth: 2,
      borderColor: t.color.linie,
      marginBottom: t.space.s4,
    } as ViewStyle,
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: t.space.s3,
    } as ViewStyle,
    betragBadge: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.l,
      color: kiColor,
    } as TextStyle,
    botschaft: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.xl,
      color: t.color.tinte,
      marginBottom: t.space.s2,
      lineHeight: 26,
    } as TextStyle,
    begruendung: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.tinte2,
      marginBottom: t.space.s4,
      lineHeight: 20,
    } as TextStyle,
    wegeBlock: {
      marginTop: t.space.s2,
      marginBottom: t.space.s4,
    } as ViewStyle,
    wegeTitle: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.tinte,
      marginBottom: t.space.s2,
    } as TextStyle,
    wegOption: {
      padding: t.space.s3,
      borderRadius: t.radius.s,
      backgroundColor: t.color.karte,
      borderWidth: t.space.kontur,
      marginBottom: t.space.s2,
    } as ViewStyle,
    wegSicher: {
      borderColor: t.color.ok,
    } as ViewStyle,
    wegRisiko: {
      borderColor: t.color.warn,
    } as ViewStyle,
    wegHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    } as ViewStyle,
    wegName: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    wegBetrag: {
      fontFamily: t.font.text,
      fontWeight: t.weight.fett,
      fontSize: t.size.m,
      color: t.color.tinte,
    } as TextStyle,
    wegDesc: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
      marginTop: 2,
    } as TextStyle,
    wegBadge: {
      fontFamily: t.font.text,
      fontSize: t.size.xs,
      color: t.color.tinte2,
      marginTop: 4,
    } as TextStyle,
    quelleRow: {
      borderTopWidth: 1,
      borderTopColor: t.color.linieWeich,
      paddingTop: t.space.s2,
      marginBottom: t.space.s4,
    } as ViewStyle,
    quelleText: {
      fontFamily: t.font.text,
      fontSize: t.size.s,
      color: t.color.tinte2,
    } as TextStyle,
    cardFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: t.space.s2,
    } as ViewStyle,
    dismissButton: {
      paddingVertical: t.space.s2,
      paddingHorizontal: t.space.s3,
    } as ViewStyle,
    dismissText: {
      fontFamily: t.font.text,
      fontSize: t.size.m,
      color: t.color.fehler,
    } as TextStyle,
    clarifyButton: {
      paddingVertical: t.space.s2,
      paddingHorizontal: t.space.s3,
      borderRadius: t.radius.s,
      backgroundColor: t.color.tinte,
    } as ViewStyle,
    clarifyButtonText: {
      fontFamily: t.font.display,
      fontWeight: t.weight.fett,
      fontSize: t.size.s,
      color: t.color.grund,
    } as TextStyle,
    nextButton: {
      marginLeft: 'auto',
    } as ViewStyle,
    cta: {
      marginTop: t.space.s4,
      marginBottom: t.space.s6,
    } as ViewStyle,
  }
}
