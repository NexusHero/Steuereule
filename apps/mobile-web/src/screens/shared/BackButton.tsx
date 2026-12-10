import { createContext, useContext } from 'react'
import { Pressable, View, type ViewStyle } from 'react-native'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { StrokeIcon } from '../../icons/StrokeIcon'

interface BackButtonProps {
  readonly accessibilityLabel: string
  readonly onPress: () => void
  /**
   * True when it goes to the previous question of the same mask, not out of it. The sheet's „Schließen“ does
   * not do that, so such a button stays inside a sheet too.
   */
  readonly stepsBack?: boolean
  readonly testID?: string
}

/**
 * True inside a sheet, whose frame has its own „Schließen“. A mask's back arrow there was a second way out of
 * the same sheet (design audit #682), so it gives way to the frame's.
 */
export const InsideSheetContext = createContext(false)

export function BackButton({ accessibilityLabel, onPress, stepsBack = false, testID }: BackButtonProps) {
  const t = useTheme()
  const insideSheet = useContext(InsideSheetContext)
  if (insideSheet && !stepsBack) return null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={makeStyles(t).backButton}
      {...(testID ? { testID } : {})}
    >
      <StrokeIcon name="arrowLeft" size={20} color={t.color.tinte} />
    </Pressable>
  )
}

export function BackButtonSpacer() {
  const insideSheet = useContext(InsideSheetContext)
  return insideSheet ? null : <View style={{ width: 44, height: 44 }} />
}

function makeStyles(t: UiTheme) {
  const backButton: ViewStyle = {
    width: 44,
    height: 44,
    borderRadius: t.radius.pille,
    borderWidth: t.space.kontur,
    borderColor: t.color.linieFeld,
    backgroundColor: t.color.karte,
    alignItems: 'center',
    justifyContent: 'center',
  }
  return { backButton }
}
