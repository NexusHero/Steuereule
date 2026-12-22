import { Pressable, Text, View } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { StrokeIcon } from '../../icons/StrokeIcon'

export function ReviewRow({ label, detail, onPress, testID }: { label: string; detail?: string; testID?: string; onPress: () => void }) {
  const t = useTheme()
  return <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={{
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s2, minHeight: 52,
    paddingVertical: t.space.s3, borderTopWidth: t.space.kontur, borderColor: t.color.linieWeich,
  }}>
    <View style={{ flex: 1, gap: t.space.s1 }}>
      <Text style={{ ...t.type.bodyStrong, color: t.color.tinte }}>{label}</Text>
      {detail ? <Text style={{ ...t.type.small, color: t.color.tinte2, fontVariant: ['tabular-nums'] }}>{detail}</Text> : null}
    </View>
    <StrokeIcon name="chevronRight" size={18} color={t.color.tinte2} />
  </Pressable>
}
