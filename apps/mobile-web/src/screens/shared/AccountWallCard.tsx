import type { ReactNode } from 'react'
import { Text, View, type ViewStyle } from 'react-native'
import { Card, useTheme } from '@steuereule/ui'

interface AccountWallCardProps {
  readonly title: string
  readonly body: string
  /** `ai` on the Eule's own page (Violett = KI), `default` everywhere else. */
  readonly variant?: 'default' | 'ai'
  /** The buttons, primary first: „Konto anlegen“, then „Einloggen“, then any way back. */
  readonly children: ReactNode
  readonly style?: ViewStyle
  readonly testID?: string
}

/**
 * What a guest sees where a page needs an account: one card, one type scale and one order of buttons on every
 * tab, so the walls of the Eule and the Verlauf no longer look like two products (design audit #682).
 */
export function AccountWallCard({ title, body, variant = 'default', children, style, testID }: AccountWallCardProps) {
  const t = useTheme()
  return (
    <Card variant={variant} style={[{ gap: t.space.s3 }, style]} {...(testID ? { testID } : {})}>
      <Text style={{ ...t.type.subhead, color: t.color.tinte }} accessibilityRole="header">
        {title}
      </Text>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{body}</Text>
      <View style={{ gap: t.space.s2, marginTop: t.space.s1 }}>{children}</View>
    </Card>
  )
}
