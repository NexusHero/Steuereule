import { COCKPIT_LAYOUT } from './CockpitScreen.styles'
import { ChurchNotices } from './CockpitRefund'
import { formatEuro, annualRentEuros, asCents } from '@steuereule/core'
import { parseGermanCents } from '../../forms/germanNumber'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Button, Chip, Input, useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getTaxEstimateControllerGetQueryKey, useTaxEstimateControllerGet, invalidateTaxYear, type TaxEstimateDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { integerFrom } from '../../forms/integer'
import { estimatedBalance } from './Calculation'
import { includedText, travel, type Topic } from './reviewTopics'
import { type Change, previewChange, previewDelta, StaleReview, writeChange, type Decision } from './reviewWrite'

interface Props {
  refreshing: boolean
  item: Topic
  contradiction: (value: number | boolean) => boolean
  year: number
  estimate: TaxEstimateDto | null
  onDone: (decision: Decision) => void
}

export function ReviewChoice(props: Props) {
  const { item, year } = props
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const [selected, select] = useState<number | boolean | 'other' | null>(null)
  const [text, setText] = useState('')
  const max = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1 ? 366 : 365
  const entered = integerFrom(text)
  const value = selected === 'other' ? (entered !== null && entered <= max ? entered : null) : selected
  if (item.data.kind === 'rent') return <RentChoice {...props} />
  if (item.data.kind === 'allowance') return <>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
      {[true, false].map(answer => <Chip key={String(answer)} active={selected === answer} testID={answer ? 'review-included' : 'review-extra'} onPress={() => select(answer)}>
        {includedText(tr, answer)}
      </Chip>)}
    </View>
    {typeof value === 'boolean' && <>
      <Text style={{ ...t.type.body, color: t.color.tinte }}>{tr(value ? 'cockpit.reading.chInside' : 'cockpit.reading.chOutside')}</Text>
      <Proposal {...props} key={String(value)} change={{ key: 'included', person: item.person, before: item.data.saved, after: value }} />
    </>}
  </>
  const { saved, count, calculated } = item.data
  const choices = [...new Set([saved ?? calculated, count])].filter((v): v is number => v !== null)
  return <>
    <View style={{ flexDirection: 'row', gap: t.space.s2, flexWrap: 'wrap' }}>
      {choices.map(n => <Chip key={n} active={selected === n} onPress={() => select(n)} testID={'review-pick-' + n}>{travel(tr, n)}</Chip>)}
      <Chip active={selected === 'other'} testID="review-custom" onPress={() => select('other')}>{tr('cockpit.reading.other')}</Chip>
    </View>
    {selected === 'other' ? <>
      <Text style={{ ...t.type.label, color: t.color.tinte }}>{tr('cockpit.reading.number')}</Text>
      <Input type="numeric" accessibilityLabel={tr('cockpit.reading.number')} value={text} onChange={setText} testID="review-number" />
      {value === null && !!text && <Text accessibilityRole="alert" style={{ ...t.type.small, color: t.color.tinte }}>{tr('cockpit.reading.badDays', { max })}</Text>}
    </> : null}
    {value === null ? <Button disabled onPress={() => {}}>{tr('cockpit.reading.accept')}</Button> :
      typeof value === 'number' && <Proposal {...props} key={value} change={{ key: item.data.second ? 'secondTravelDays' : 'travelDays', person: item.person, before: saved, after: value }} />}
  </>
}

function RentChoice(props: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const data = props.item.data
  const [monthly, setMonthly] = useState(false)
  const [months, setMonths] = useState('')
  const [text, setText] = useState(data.kind === 'rent' && data.field.value != null ? String(data.field.value) : '')
  const count = monthly ? integerFrom(months) : 1
  const cents = parseGermanCents(text)
  const annual = cents !== null && Number.isSafeInteger(cents) && count !== null ? annualRentEuros(asCents(cents), count) : null
  const field = { flexGrow: 1, flexBasis: COCKPIT_LAYOUT.rentFieldBasis, gap: t.space.s2 }
  const label = tr(monthly ? 'cockpit.reading.monthly' : 'cockpit.reading.annual') + ' (€)'
  const style = { ...t.type.label, color: t.color.tinte, fontVariant: ['tabular-nums'] as ['tabular-nums'] }
  return <>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
      {[false, true].map(mode => <Chip key={String(mode)} active={monthly === mode} testID={mode ? 'review-monthly' : 'review-annual'} onPress={() => {
        if (mode !== monthly) { setText(''); setMonthly(mode) }
      }}>{tr(mode ? 'cockpit.reading.monthly' : 'cockpit.reading.annual')}</Chip>)}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
      <View style={field}>
        <Text style={style}>{label}</Text>
        <Input type="decimal" accessibilityLabel={label} value={text} onChange={setText} testID="review-rent" />
      </View>
      {monthly && <View style={field}>
        <Text style={style}>{tr('cockpit.reading.months')}</Text>
        <Input type="numeric" accessibilityLabel={tr('cockpit.reading.months')} value={months} onChange={setMonths} testID="review-months" />
      </View>}
    </View>
    {annual !== null ? <>
      {monthly && <Text style={style}>{tr('cockpit.reading.annualTotal', { amount: formatEuro(annual) })}</Text>}
      {data.kind === 'rent' && <Proposal {...props} key={annual} change={{ key: 'rent', person: 'A', propertyId: data.propertyId, before: data.field, after: annual }} />}
    </> : !!text && (!monthly || !!months) && <Text accessibilityRole="alert" style={style} testID="review-invalid">{tr('cockpit.reading.invalidRent')}</Text>}
  </>
}

function Proposal({ refreshing, item, year, estimate, onDone, contradiction, change }: Props & { change: Change }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const client = useQueryClient()
  const message = useApiFailureMessage()
  const [ready, setReady] = useState(false)
  const conflict = contradiction(change.after)
  const blocked = conflict && change.key !== 'rent'
  const unchanged = change.key === 'rent' ? change.before.kind === 'erfasst' && change.before.value === change.after : change.before === change.after
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 250)
    return () => clearTimeout(timer)
  }, [])
  // Observe the existing GET without issuing a second one. A new basis needs its own preview.
  const basis = useTaxEstimateControllerGet(year, { query: { enabled: false } })
  const basisRevision = basis.data?.headers.get('x-case-revision')
  const baseline = getTaxEstimateControllerGetQueryKey(year)
  // The endpoint is a read with a private POST body. Keep it cancellable, never reuse a previous visit.
  const proposal = useQuery({
    queryKey: ['cockpit-preview', year, basisRevision ?? basis.dataUpdatedAt, item.id, change],
    queryFn: async ({ signal }) => {
      const current = await previewChange(year, change, signal)
      if (basisRevision && current.revision !== basisRevision) throw new StaleReview()
      return current
    },
    enabled: ready && !basis.isFetching && !unchanged && !blocked, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false,
  })
  const save = useMutation({
    mutationFn: async () => {
      const proposed = unchanged ? null : proposal.data
      const revision = proposed ? await writeChange(year, proposed.change, proposed.revision, false) : null
      if (proposed) await invalidateTaxYear(client, year)
      const value = change.after
      const after = typeof value === 'boolean' ? includedText(tr, value) : change.key === 'rent' ? formatEuro(value) : travel(tr, value)
      return { id: item.id, label: tr('cockpit.reading.person', { person: item.person }) + ' · ' + item.label,
        before: item.value, after, revision, change: proposed?.change ?? null }
    },
    onSuccess: onDone,
  })
  const error = save.error ?? proposal.error
  const text = { ...t.type.body, color: t.color.tinte, fontVariant: ['tabular-nums'] as ['tabular-nums'] }
  if (blocked) return <Text testID="review-conflict" accessibilityRole="alert" style={text}>{tr('cockpit.reading.chConflict')}</Text>
  if (error) return <>
    <Text accessibilityRole="alert" style={text}>{error instanceof StaleReview ? tr('cockpit.reading.stale') : message(error)}</Text>
    <Button variant="ghost" onPress={() => { save.reset(); void client.invalidateQueries({ queryKey: baseline }); void proposal.refetch() }}>{tr('cockpit.reading.retry')}</Button>
  </>
  const preview = proposal.isFetching || basis.isFetching ? null : proposal.data
  return <>
    {conflict && <Text testID="review-rent-warning" accessibilityRole="alert" style={text}>{tr('cockpit.reading.rentConflict')}</Text>}
    {preview && <View testID="review-impact" accessibilityLiveRegion="polite" style={{ gap: t.space.s1, padding: t.space.s3, backgroundColor: t.color.flaeche, borderRadius: t.radius.m }}>
      <Text style={{ ...t.type.labelStrong, color: t.color.tinte }}>{tr('cockpit.reading.preview')}</Text>
      <Text style={text}>{preview.result.result ? estimatedBalance(preview.result.result, tr) : tr('cockpit.reading.noFigure')}</Text>
      {estimate?.result && <Text style={{ ...text, ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.reading.previous')} · {estimatedBalance(estimate.result, tr)}</Text>}
      <Text style={text}>{previewDelta(tr, estimate, preview.result)}</Text>
      <ChurchNotices estimate={preview.result} alreadyShown={estimate} />
    </View>}
    <Button testID="review-accept" disabled={refreshing || save.isPending || (!unchanged && !preview)} onPress={() => save.mutate()}>
      {tr(save.isPending ? 'cockpit.reading.working' : unchanged ? 'cockpit.reading.confirm' : preview ? 'cockpit.reading.accept' : 'cockpit.reading.waiting')}
    </Button>
  </>
}
