import { Pressable, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useYearHistoryControllerGet } from '@steuereule/api-client'
import { toGermanDate } from '@steuereule/core'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { returnFilingState } from '@steuereule/core'

/** Same status as in the cockpit. Do not equate an open year with a missed mandatory filing deadline. */
export function ChatYearStatus({ year, open }: { readonly year: number; readonly open: () => void }) {
  const history = useYearHistoryControllerGet({ query: { staleTime: 60_000 } })
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const item = history.data?.data.list?.find((entry) => entry.year === year)
  const { assessed, filed } = returnFilingState(item)
  const appeal = history.data?.data.openItems?.find((entry) => entry.year === year && entry.kind === 'einspruchsfrist')?.deadline
  if (history.isPending) return null
  const label = history.isError ? tr('eule.pruefeJahr', { year })
    : appeal?.running ? tr('eule.einspruchJahr', { year, date: toGermanDate(appeal.endsOn) })
    : assessed ? tr('eule.bescheidJahr', { year })
    : filed ? tr('eule.abgegebenJahr', { year }) : tr('eule.pruefeJahr', { year })
  return <Pressable onPress={open} testID="chat-year-status" accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
    <Text style={{ color: t.color.tinte }}>{label} →</Text>
  </Pressable>
}
