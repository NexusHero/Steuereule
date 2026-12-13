import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import type { Next } from './cockpitTypes'

export function CockpitTask({ next }: { next: Next }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const compact = useBreakpoint() === 's'
  return (
    <View testID="cockpit-task" style={{ width: '100%', marginTop: t.space.s4, padding: compact ? t.space.s4 : t.space.s5,
      flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center',
      backgroundColor: t.mode === 'dark' ? t.color.nachtKarte : t.color.kiWeich, borderRadius: t.radius.lg, gap: t.space.s2 }}>
      <View style={{ flex: compact ? undefined : 1, gap: t.space.s1 }}>
        <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.taskLabel')}</Text>
        <Text accessibilityRole="header" style={{ ...t.type.title, color: t.color.tinte }}>{next.label}</Text>
      </View>
      <Button onPress={next.onPress} style={compact ? { marginTop: t.space.s1 } : { width: 180 }} testID="cockpit-weiter">
        {tr('cockpit.taskContinue')}
      </Button>
    </View>
  )
}

