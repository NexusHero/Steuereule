import type { TextStyle, ViewStyle } from 'react-native'
import type { UiTheme } from '@steuereule/ui'

/** What the lists beside the chat (conversations, notes, context) look alike in: headings, help, links, errors. */
export function makeSidePanelStyles(t: UiTheme) {
  return {
    wrap: { gap: t.space.s3 } as ViewStyle,
    heading: { ...t.type.cardTitle, fontWeight: t.weight.fett, color: t.color.tinte } as TextStyle,
    help: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    meta: { ...t.type.caption, color: t.color.tinte2 } as TextStyle,
    link: { minHeight: 44, justifyContent: 'center' } as ViewStyle,
    linkText: { ...t.type.small, color: t.color.kiTinte, textDecorationLine: 'underline' } as TextStyle,
    failed: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
