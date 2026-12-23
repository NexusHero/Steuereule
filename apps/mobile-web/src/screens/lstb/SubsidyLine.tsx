import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useTheme } from '@steuereule/ui'
import { formatEuro } from '@steuereule/core'
import {
  getLstbControllerGetLinesQueryKey,
  getLstbControllerGetSubsidiesQueryKey,
  getTaxEstimateControllerGetQueryKey,
  useLstbControllerGetLines,
  useLstbControllerGetSubsidies,
  useLstbControllerSetSubsidies,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { watchSaveResult } from '../../forms/saveFeedback'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'
import { LineInput, makeStyles } from './ChurchTaxLines'

export interface SubsidyLineProps {
  readonly taxYear: number
  readonly params: { readonly person: 'B' } | undefined
  /** usePendingMutations().track of the screen, so leaving waits for the save and shows a failure. */
  readonly track: (promise: Promise<unknown>) => void
}

/**
 * LStB Zeile 24 a–c (ADR-0090): the employer's tax-free subsidies to health and care insurance, asked as the
 * health part (24a or 24b) while 24c has its own line; the server keeps the sum. Optional;
 * whoever has them deducts only what they bore themselves, so the estimate takes them off.
 */
export function SubsidyLine({ taxYear, params, track }: SubsidyLineProps) {
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(useTheme())
  const queryClient = useQueryClient()
  const query = useLstbControllerGetSubsidies(taxYear, params)
  const save = useLstbControllerSetSubsidies()
  const lines = useLstbControllerGetLines(taxYear, params)

  if (query.isPending) return <Text style={s.help}>{tr('lstb.zuschuesse.loading')}</Text>
  if (query.isError) return <InlineLoadFailure what={tr('lstb.zuschuesse.loadError')} error={query.error} onRetry={() => void query.refetch()} testID="lstb-zuschuesse-ladefehler" />
  const total = query.data.data.zuschuesseKvPv
  // A failed lines query only hides this hint; the field itself is the subsidies' own query.
  const subsidyOpen = lines.data?.data.subsidyOpen === true
  // The user types the health part (24a or 24b); the server adds the care part 24c, which has its own line.
  const healthPart = lines.data === undefined ? total : lines.data.data.zuschussKv
  const carePart = lines.data?.data.zuschussPv ?? null

  function commit(value: number | null) {
    if (healthPart === value) return
    track(
      watchSaveResult(save.mutateAsync({ jahr: taxYear, data: { zuschussKv: value }, ...(params ? { params } : {}) })).then(() => {
        void queryClient.invalidateQueries({ queryKey: getLstbControllerGetSubsidiesQueryKey(taxYear, params) })
        void queryClient.invalidateQueries({ queryKey: getLstbControllerGetLinesQueryKey(taxYear, params) })
        void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
      }),
    )
  }

  return (
    <View style={s.section}>
      <Text style={s.heading}>{tr('lstb.zuschuesse.heading')}</Text>
      <Text style={s.help}>{tr('lstb.zuschuesse.help')}</Text>
      <LineInput label={tr('lstb.zuschuesse.zeile24')} stored={healthPart} onCommit={commit} testID="lstb-zuschuesse" />
      {total !== null && carePart !== null && carePart > 0 ? (
        <Text style={s.help} testID="lstb-zuschuesse-summe">
          {tr('lstb.zuschuesse.summe', { betrag: formatEuro(total) })}
        </Text>
      ) : null}
      {subsidyOpen ? (
        <Text style={s.error} accessibilityRole="alert" testID="lstb-zuschuesse-offen">
          {tr('lstb.zuschuesse.offen')}
        </Text>
      ) : null}
    </View>
  )
}
