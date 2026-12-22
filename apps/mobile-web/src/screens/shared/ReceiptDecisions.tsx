import { useFilingReadiness } from './useFilingReadiness'
import { useContext, useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { NavigationContext } from '@react-navigation/native'
import { Button, Card, useTheme } from '@steuereule/ui'
import { formatDraftValue, receiptReview } from '@steuereule/core'
import {
  getReceiptControllerListQueryKey, invalidateTaxYear, useAdvisorControllerApplyAction,
  useAdvisorControllerDismissAction, useConfirmationControllerGet, useTaxEstimateControllerGet,
  type ReceiptResponseDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useOptionalSwitchToTab } from '../../navigation/ShellState'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { ReceiptFileModal } from './ReceiptFileModal'

type Props = { year: number; focus: ((id: string) => void) | undefined }
type Candidate = NonNullable<ReceiptResponseDto['pendingFields']>[number]
export default function ReceiptDecisions({ year, focus }: Props) {
  const inbox = useReceiptInbox({})
  const { t } = useTranslation(APP_NS)
  if (inbox.isError) return <Button onPress={() => void inbox.refetch()}>{t('evidenceReview.partial')}</Button>
  if (!inbox.data || inbox.isFetching) return <Text>{t('belege.loading')}</Text>
  if (inbox.hasNextPage) return <Button onPress={() => void inbox.fetchNextPage()}>{t('evidenceReview.more')}</Button>
  return <Review year={year} focus={focus} docs={inbox.data.pages.flatMap(p => p.items)} />
}

function Review({ year, focus, docs }: Props & { docs: ReceiptResponseDto[] }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const marks = useConfirmationControllerGet(year)
  const plan = receiptReview(year, docs, marks.data?.data.receiptLinks)
  const [preview, setPreview] = useState<ReceiptResponseDto | null>(null)
  const navigation = useContext(NavigationContext)
  const switchTab = useOptionalSwitchToTab()
  const [checks, setChecks] = useState(false)
  const actions = new Map(docs.flatMap(doc => (doc.pendingFields ?? []).filter(a => a.taxYear === year).map(a => [a.actionId, a] as const)))
  const decide = useDecision(year)
  if (marks.isError) return <Button onPress={() => void marks.refetch()}>{t('evidenceReview.partial')}</Button>
  if (!marks.data) return <Text>{t('belege.loading')}</Text>
  return <Card>
    <View style={{ gap: theme.space.s2 }}>
      <Text testID="decisions-count" style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{t('decisions.count', { year, count: plan.decisions.length })}</Text>
      {Object.entries(plan.totals).map(([person, totals]) => totals.files + totals.copies + totals.fields + totals.questions > 0 &&
        <Text key={person}>{person === 'unassigned' ? t('decisions.unassigned') : t('paperComparison.person', { person })} · {t('decisions.numbers', totals)}</Text>)}
      {!!decide.error && <Text testID="decision-error" accessibilityRole="alert">{decide.error}</Text>}
      {plan.decisions.map((row, index) => <View key={row.kind + index} style={{ gap: theme.space.s1 }}>
        <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{index + 1} · {t(`decisions.${row.kind}`)}</Text>
        {docs.filter(doc => row.receipts.includes(doc.id)).map(doc => <View key={doc.id}>
          <Text>{doc.fileName}{doc.belegdatum ? ' · ' + doc.belegdatum : ''}</Text>
          {doc.hasFile && <Button variant="ghost" onPress={() => setPreview(doc)}>{t('evidenceReview.open')}</Button>}
          {focus || switchTab ? <Button variant="ghost" onPress={() => focus ? focus(doc.id) : switchTab?.('Receipts')}>{t('decisions.open')}</Button> : null}
        </View>)}
        {row.kind==='confirm' && !row.actions.length && navigation && <Button onPress={() => navigation.navigate('Cockpit', {screen:'Confirmation',params:{year:String(year)}})}>{t('decisions.confirmations')}</Button>}
        {row.actions.map(id => {
          const field = actions.get(id)
          return field ? <Decision key={id} field={field} decide={decide} /> : null
        })}
      </View>)}
      {preview && <ReceiptFileModal receiptId={preview.id} fileName={preview.fileName} onClose={() => setPreview(null)} />}
      <Text>{t('decisions.mandatory')}</Text>
      <Button variant="leise" onPress={() => setChecks(!checks)}>{t('decisions.checks')}</Button>
      {checks && <Readiness year={year} />}
      {navigation && <Button variant="ghost" onPress={() => navigation.navigate('Cockpit', { screen: 'Interview', params: { year } })}>{t('decisions.interview')}</Button>}
    </View>
  </Card>
}

function useDecision(year: number) {
  const { t } = useTranslation(APP_NS)
  const describe = useApiFailureMessage()
  const [error, setError] = useState('')
  const apply = useAdvisorControllerApplyAction()
  const dismiss = useAdvisorControllerDismissAction()
  const client = useQueryClient()
  async function run(actionId: string, take: boolean) {
    setError('')
    try {
      await (take ? apply : dismiss).mutateAsync({ jahr: year, actionId })
      await invalidateTaxYear(client, year)
      await client.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
    } catch (reason) {
      setError(classifyApiFailure(reason).status === 409 ? t('decisions.stale') : describe(reason))
    }
  }
  return { run, busy: apply.isPending || dismiss.isPending, error }
}

function Decision({ field, decide }: { field: Candidate; decide: ReturnType<typeof useDecision> }) {
  const { t } = useTranslation(APP_NS)
  const format = (value: string) => formatDraftValue(field.screen, field.field, value)
  const title = field.choice === 'add' ? 'decisions.add' : field.choice === 'replace' ? 'decisions.replace' : 'decisions.take'
  return <View>
    <Text>{t('paperComparison.person', { person: field.person })} · {field.label}{field.period ? ' · ' + field.period : ''}</Text>
    <Text>{field.prior == null ? t('paperComparison.missing') : format(field.prior)} → {format(field.value)}</Text>
    <Text>{field.effect ? t('decisions.effect', { effect: field.effect }) : t('decisions.noEffect')}</Text>
    <Button testID={'choose-' + field.actionId} disabled={decide.busy} onPress={() => void decide.run(field.actionId, true)}>{t(title)}</Button>
    <Button variant="ghost" disabled={decide.busy} onPress={() => void decide.run(field.actionId, false)}>{t('decisions.keep')}</Button>
  </View>
}

function Readiness({ year }: { year: number }) {
  const { t } = useTranslation(APP_NS)
  const estimate = useTaxEstimateControllerGet(year)
  const {paper,clear} = useFilingReadiness(year)
  const confirm = useConfirmationControllerGet(year)
  const navigation = useContext(NavigationContext)
  const state = (ready: boolean) => t(ready ? 'decisions.ready' : 'decisions.blocked')
  const prepared = paper && clear && confirm.isSuccess
  return <>
    <Text>{t('decisions.status', {
      estimate: state(!!estimate.data?.data.result), paper: state(paper),
      submit: confirm.data?.data.annexes.some(a => a.unconfirmed > 0)
        ? t('decisions.confirmations')
        : t(prepared ? 'decisions.prepared' : 'decisions.blocked'),
    })}</Text>
    {navigation && <Button onPress={() => navigation.navigate('Cockpit', { screen: 'Confirmation', params: { year: String(year) } })}>{t('decisions.confirmations')}</Button>}
  </>
}
