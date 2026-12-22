import { Pressable, Text, View } from 'react-native'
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
    <View testID="cockpit-task" style={{ width: '100%', paddingVertical: t.space.s3,
      flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: t.space.s3 }}>
      <View style={{ flex: compact ? undefined : 1, gap: t.space.s1 }}>
        <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.taskLabel')}</Text>
        <Text accessibilityRole="header" style={{ ...(compact ? t.type.headline : t.type.title), color: t.color.tinte }}>{next.label}</Text>
        {next.deferred ? (
          <Pressable accessibilityRole="button" onPress={next.deferred.onPress} testID="cockpit-vertagt" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ ...t.type.label, color: t.color.tinte, textDecorationLine: 'underline' }}>{tr('strom.vertagt', { topic: next.deferred.label })}</Text>
          </Pressable>
        ) : null}
      </View>
      <Button accessibilityLabel={`${tr('cockpit.taskContinue')}: ${next.label}`} onPress={next.onPress} style={compact ? { marginTop: t.space.s1 } : { width: COCKPIT_LAYOUT.nextButtonWidth }} testID="cockpit-weiter">
        {tr('cockpit.taskContinue')}
      </Button>
    </View>
  )
}

