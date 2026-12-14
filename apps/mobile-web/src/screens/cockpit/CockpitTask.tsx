import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { COCKPIT_LAYOUT } from './CockpitScreen.styles'
import type { Next } from './cockpitTypes'

export function CockpitTask({ next }: { next: Next }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const compact = useBreakpoint() === 's'
  return (
    <View testID="cockpit-task" style={{ width: '100%', marginTop: t.space.s4, padding: compact ? t.space.s4 : t.space.s5,
      flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center',
      backgroundColor: t.mode === 'dark' ? t.color.nachtKarte : t.color.tinte, borderRadius: t.radius.lg, gap: t.space.s2 }}>
      <View style={{ flex: compact ? undefined : 1, gap: t.space.s1 }}>
        <Text style={{ ...t.type.small, color: t.mode === 'dark' ? t.color.tinte2 : t.color.grund }}>{tr('cockpit.taskLabel')}</Text>
        <Text accessibilityRole="header" style={{ ...(compact ? t.type.cardTitle : t.type.title), color: t.mode === 'dark' ? t.color.tinte : t.color.grund }}>{next.label}</Text>
      </View>
      <Button accessibilityLabel={`${tr('cockpit.taskContinue')}: ${next.label}`} onPress={next.onPress} style={compact ? { marginTop: t.space.s1 } : { width: COCKPIT_LAYOUT.nextButtonWidth }} testID="cockpit-weiter">
        {tr('cockpit.taskContinue')}
      </Button>
    </View>
  )
}

