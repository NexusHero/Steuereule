import { formatEuro, WHOLE_EURO } from '@steuereule/core'
import { parseGermanCents } from '../shared/germanNumber'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Button, Chip, Input, useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateTaxYear, type TaxEstimateDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { apiFailureMessage, useApiFailureMessage } from '../../net/apiFailure'
import { integerFrom } from '../shared/integer'
import { estimatedBalance } from './Calculation'
import { includedText, travel, type Topic } from './reviewTopics'
import { correction, previewChange, previewDelta, StaleReview, writeChange, type Decision, type Preview } from './reviewWrite'

interface Props {
  item: Topic
  year: number
  estimate: TaxEstimateDto | null
  onDone: (decision: Decision) => void
}

export function ReviewChoice({ item, year, estimate, onDone }: Props) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const [selected, select] = useState<number | boolean | 'other' | null>(null)
  const [text, setText] = useState('')
  const max = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1 ? 366 : 365
  const entered = integerFrom(text)
  const value = selected === 'other' ? (entered !== null && entered <= max ? entered : null) : selected
  if (item.data.kind === 'rent') return <RentChoice item={item} year={year} estimate={estimate} onDone={onDone} />
  if (item.data.kind === 'allowance') return <>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
      {[true, false].map(answer => <Chip key={String(answer)} active={selected === answer} testID={answer ? 'review-included' : 'review-extra'} onPress={() => select(answer)}>
        {includedText(tr, answer)}
      </Chip>)}
    </View>
    {typeof value === 'boolean' && <>
      <Text style={{ ...t.type.body, color: t.color.tinte }}>{tr(value ? 'cockpit.reading.chInside' : 'cockpit.reading.chOutside')}</Text>
      <Proposal key={String(value)} item={item} year={year} estimate={estimate} onDone={onDone} value={value} />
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
      <Proposal key={String(value)} item={item} year={year} estimate={estimate} onDone={onDone} value={value} />}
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
  const total = cents != null && count != null && count > 0 && count <= 12 ? cents * count : null
  const annual = total !== null && total % WHOLE_EURO === 0 && total <= 9_999_999 * WHOLE_EURO ? total / WHOLE_EURO : null
  const label = tr(monthly ? 'cockpit.reading.monthly' : 'cockpit.reading.annual') + ' (€)'
  const style = { ...t.type.label, color: t.color.tinte }
  return <>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
      {[false, true].map(mode => <Chip key={String(mode)} active={monthly === mode} testID={mode ? 'review-monthly' : 'review-annual'} onPress={() => {
        if (mode !== monthly) { setText(''); setMonthly(mode) }
      }}>{tr(mode ? 'cockpit.reading.monthly' : 'cockpit.reading.annual')}</Chip>)}
    </View>
    <Text style={style}>{label}</Text>
    <Input type="decimal" accessibilityLabel={label} value={text} onChange={setText} testID="review-rent" />
    {monthly && <>
      <Text style={style}>{tr('cockpit.reading.months')}</Text>
      <Input type="numeric" accessibilityLabel={tr('cockpit.reading.months')} value={months} onChange={setMonths} testID="review-months" />
    </>}
    {annual !== null ? <>
      {monthly && <Text style={style}>{tr('cockpit.reading.annualTotal', { amount: formatEuro(annual) })}</Text>}
      <Proposal {...props} key={annual} value={annual} />
    </> : !!text && (!monthly || !!months) && <Text accessibilityRole="alert" style={style} testID="review-invalid">{tr('cockpit.reading.invalidRent')}</Text>}
  </>
}

function Proposal({ item, year, estimate, onDone, value }: Props & { value: number | boolean }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const message = useApiFailureMessage()
  const client = useQueryClient()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const [change] = useState(() => correction(item, value))
  const unchanged = change.key === 'rent' ? change.before.kind === 'erfasst' && change.before.value === change.after : change.before === change.after
  useEffect(() => {
    if (unchanged) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void previewChange(year, change, controller.signal).then(result => {
        if (!controller.signal.aborted) setPreview(result)
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof StaleReview ? tr('cockpit.reading.stale') : apiFailureMessage(failure, tr))
      })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [year, change, attempt, unchanged, tr])
  async function save() {
    if (writing.current || (!preview && !unchanged)) return
    writing.current = true
    setBusy(true)
    try {
      const revision = preview ? await writeChange(year, preview.change, preview.revision, false) : null
      if (preview) await invalidateTaxYear(client, year)
      onDone({ id: item.id, label: item.label, before: item.value, after: typeof value === 'boolean' ? includedText(tr, value) : change.key === 'rent' ? formatEuro(value) : travel(tr, value), revision, change: preview?.change ?? null })
    } catch (reason) {
      setError(reason instanceof StaleReview ? tr('cockpit.reading.stale') : message(reason))
    } finally { writing.current = false; setBusy(false) }
  }
  const text = { ...t.type.body, color: t.color.tinte }
  if (error) return <>
    <Text accessibilityRole="alert" style={text}>{error}</Text>
    <Button variant="ghost" onPress={() => { setError(''); setPreview(null); retry(attempt + 1) }}>{tr('cockpit.reading.retry')}</Button>
  </>
  return <>
    {preview && <View testID="review-impact" accessibilityLiveRegion="polite" style={{ gap: t.space.s1, padding: t.space.s3, backgroundColor: t.color.flaeche, borderRadius: t.radius.m }}>
      <Text style={{ ...t.type.labelStrong, color: t.color.tinte }}>{tr('cockpit.reading.preview')}</Text>
      <Text style={text}>{preview.result.result ? estimatedBalance(preview.result.result, tr) : tr('cockpit.reading.noFigure')}</Text>
      {estimate?.result && <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('cockpit.reading.previous')} · {estimatedBalance(estimate.result, tr)}</Text>}
      <Text style={text}>{previewDelta(tr, estimate, preview.result)}</Text>
    </View>}
    <Button testID="review-accept" disabled={busy || (!unchanged && !preview)} onPress={() => void save()}>
      {tr(busy ? 'cockpit.reading.working' : unchanged ? 'cockpit.reading.confirm' : preview ? 'cockpit.reading.accept' : 'cockpit.reading.waiting')}
    </Button>
  </>
}
