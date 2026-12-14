import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTheme, inkOnFunke } from '../theme/useTheme'

interface SwitchProps {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly testID?: string
}

export function Switch({ label, checked, onChange, testID }: SwitchProps) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <Pressable accessibilityRole="switch" aria-checked={checked} accessibilityState={{ checked }}
      accessibilityLabel={label} onPress={() => onChange(!checked)} testID={testID}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.s3, minHeight: 48, padding: t.space.s1,
        borderRadius: t.radius.s, borderWidth: 2, borderColor: focused ? t.color.tinte : 'transparent' }}>
      <Text style={{ ...t.type.body, flex: 1, color: t.color.tinte }}>{label}</Text>
      <View style={{ width: 48, height: 28, padding: 2, borderWidth: 1, borderColor: t.color.linieFeld, borderRadius: t.radius.pille, alignItems: checked ? 'flex-end' : 'flex-start', backgroundColor: checked ? t.color.funke : t.color.linieWeich }}>
        <View style={{ width: 22, height: 22, borderRadius: t.radius.pille, backgroundColor: checked ? inkOnFunke(t) : t.color.tinte }} />
      </View>
    </Pressable>
  )
}
