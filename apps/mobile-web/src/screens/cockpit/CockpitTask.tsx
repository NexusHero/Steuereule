import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useOptionalSwitchToTab } from '../../navigation/ShellState'
import { OwlMark } from '../../marks/OwlMark'
import { useCockpitLayout } from './HorizonFrame'
import { ReviewRow } from './ReviewRow'
import type { Next } from './cockpitTypes'

export function TaskActions({ add, children }: { add?: (() => void) | undefined; children?: React.ReactNode }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const switchTab = useOptionalSwitchToTab()
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, alignItems: 'stretch' }}>
    {add && <View style={children ? { flexBasis: 105, flexGrow: 0 } : { width: '100%' }}>
      <Button variant="leise" style={{ paddingHorizontal: t.space.s2 }} onPress={switchTab ? () => switchTab('Receipts', 'upload') : add} testID="cockpit-add-receipt">
        {tr('cockpit.reading.addReceipt')}
      </Button>
    </View>}
    {children && <View style={{ flexGrow: 1, flexBasis: 154 }}>{children}</View>}
  </View>
}

export function CockpitTask({ next, quiet, add }: { next: Next; quiet?: boolean; add?: (() => void) | undefined }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { beside, bp } = useCockpitLayout()
  const compact = bp === 's' || beside
  const deferred = next.deferred ? (
    <Pressable accessibilityRole="button" onPress={next.deferred.onPress} testID="cockpit-vertagt" style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ ...t.type.label, color: t.color.tinte, textDecorationLine: 'underline' }}>{tr('strom.vertagt', { topic: next.deferred.label })}</Text>
    </Pressable>
  ) : null
  if (quiet) return <View testID="cockpit-task">
    <ReviewRow testID="cockpit-weiter" label={next.label} onPress={next.onPress} />
    {deferred}
  </View>
  return (
    <View testID="cockpit-task" style={{ width: '100%', paddingVertical: t.space.s3, gap: t.space.s2,
      flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center' }}>
      <View style={{ flex: compact ? undefined : 1, gap: t.space.s2 }}>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.taskLabel')}</Text>
      <View style={{ flexDirection: 'row', gap: t.space.s2, alignItems: 'center' }}>
        <OwlMark size={36} variant="tinte" />
        <Text accessibilityRole="header" style={{ ...(compact ? t.type.cardTitle : t.type.headline), flex: 1, color: t.color.tinte }}>{next.label}</Text>
      </View>
      {deferred}
      </View>
      <TaskActions add={add}>
        <Button accessibilityLabel={`${tr('cockpit.taskContinue')}: ${next.label}`} onPress={next.onPress} testID="cockpit-weiter">
          {tr('cockpit.taskContinue')}
        </Button>
      </TaskActions>
    </View>
  )
}
