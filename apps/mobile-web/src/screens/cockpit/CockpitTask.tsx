import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { actionCardColors, Button, useTheme, useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { COCKPIT_LAYOUT } from './CockpitScreen.styles'
import type { Next } from './cockpitTypes'

export function CockpitTask({ next }: { next: Next }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const colors = actionCardColors(t)
  const compact = useBreakpoint() === 's'
  return (
    <View testID="cockpit-task" style={{ width: '100%', marginTop: t.space.s4, padding: compact ? t.space.s4 : t.space.s5,
      flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center',
      backgroundColor: colors.surface, borderRadius: t.radius.lg, gap: t.space.s2 }}>
      <View style={{ flex: compact ? undefined : 1, gap: t.space.s1 }}>
        <Text style={{ ...t.type.small, color: colors.caption }}>{tr('cockpit.taskLabel')}</Text>
        <Text accessibilityRole="header" style={{ ...(compact ? t.type.cardTitle : t.type.title), color: colors.ink }}>{next.label}</Text>
        {next.deferred ? (
          <Pressable accessibilityRole="button" onPress={next.deferred.onPress} testID="cockpit-vertagt" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ ...t.type.label, color: colors.ink, textDecorationLine: 'underline' }}>{tr('strom.vertagt', { topic: next.deferred.label })}</Text>
          </Pressable>
        ) : null}
      </View>
      <Button accessibilityLabel={`${tr('cockpit.taskContinue')}: ${next.label}`} onPress={next.onPress} style={compact ? { marginTop: t.space.s1 } : { width: COCKPIT_LAYOUT.nextButtonWidth }} testID="cockpit-weiter">
        {tr('cockpit.taskContinue')}
      </Button>
    </View>
  )
}

