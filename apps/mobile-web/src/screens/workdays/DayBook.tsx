import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Chip, Input, useTheme } from '@steuereule/ui'
import { attendance, dayKinds, editDays, publicHolidays, toGermanDate, toIsoDate, undoImportedDays, type WorkDay, type DayKind } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { useYearDraft } from '../../forms/useYearDraft'
import { dayExport } from './dayExport'
import { downloadBytes, paperPdf } from '../shared/documentExport'
import { ReceiptPickerButton } from '../../documents/ReceiptPickerButton'
import type { useWorkdaysForm } from './useWorkdaysForm'
import { calendarImport } from './calendarImport'

type Props = { form: ReturnType<typeof useWorkdaysForm>; year: number; person: 'A' | 'B' }
type Preview = { days: WorkDay[]; skipped: number; selected: Set<number> }
const dates = (from: string, to: string) => Array.from({ length: 1 + (Date.parse(to) - Date.parse(from)) / 86400000 },
  (_, index) => new Date(Date.parse(from) + index * 86400000).toISOString().slice(0, 10))
const choice = [true, false, null]
const style = { flexDirection: 'row', flexWrap: 'wrap', gap: 6 } as const

function bounds(year: number, fields: Props['form']['fields'], job: WorkDay['job']) {
  const start = job === 1 ? fields.firstFrom : fields.secondFrom
  const stop = job === 1 && fields.changed ? fields.firstUntil : fields.lastUntil
  return { start: start || '01.01.' + year, stop: stop || '31.12.' + year }
}

export default function DayBook({ year, person, form }: Props) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const draft = useYearDraft<'calendar'>(year, person, 'calendar', { days: [], applied: null })
  const { days, applied } = draft.data
  const { fields } = form
  const [job, setJob] = useState<WorkDay['job']>(1)
  const period = bounds(year, fields, job)
  const [from, setFrom] = useState(period.start)
  const [to, setTo] = useState(period.start)
  const [country, setCountry] = useState<WorkDay['country']>('DE')
  const [kind, setKind] = useState<DayKind>('office')
  const [returned, setReturned] = useState<boolean | null>(null)
  const [night, setNight] = useState<boolean | null>(null)
  const [separate, setSeparate] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [last, setLast] = useState<WorkDay[]>([])
  const [feedback, setFeedback] = useState('')
  const [show, setShow] = useState(false)
  const [applying, setApplying] = useState(false)
  const region = job === 1 ? fields.region : fields.secondRegion
  const holidays = new Set(region ? publicHolidays(year, region) : [])
  const { begin, end, valid, range } = selectedRange(year,from,to,period)
  const summary = attendance(days)
  const pending = preview?.days.filter((_, i) => preview.selected.has(i)) ?? []
  const proposed = editDays(days, pending)
  const outside = days.filter(d => {
    const limits = bounds(year, fields, d.job)
    return (d.job === 2 && !fields.changed) || d.date < (toIsoDate(limits.start) ?? 'x') || d.date > (toIsoDate(limits.stop) ?? '')
  })
  const unresolved = [...new Set([...summary.unresolved, ...outside.map(d => d.date)])]
  const busy = draft.busy || applying
  const bool = (v: boolean | null) => t(v === null ? 'dayBook.unknown' : v ? 'dayBook.yes' : 'dayBook.no')
  function change(updated: WorkDay[]) {
    draft.change({ days: updated, applied })
    setFeedback('')
    setPreview(null)
  }
  function pickDay(date: string, route: WorkDay['job']) {
    const item = days.find(d => d.job === route && d.date === date)
    setJob(route)
    setFrom(toGermanDate(date)!)
    setTo(toGermanDate(date)!)
    setPreview(null)
    if (item) {
      setKind(item.kind)
      setCountry(item.country)
      setReturned(item.returned)
      setNight(item.night)
      setSeparate(item.separate)
    }
  }
  function propose(rows: WorkDay[], skipped = 0) {
    setFeedback('')
    setPreview({ days: rows, skipped, selected: new Set(rows.map((_, index) => index)) })
  }
  function record(pattern: boolean) {
    const rows = range.map((date): WorkDay => {
      const weekday = new Date(date).getUTCDay() || 7
      const off = pattern && (!fields.workdays.some(d => d === weekday) || holidays.has(date))
      return { date, job, country, kind: off ? 'free' : kind, returned: off ? null : returned, night: off ? null : night, separate, origin: pattern ? 'pattern' : 'manual' }
    })
    if (pattern) propose(rows)
    else change(editDays(days, rows).days)
  }
  async function importFile(file: File) {
    setPreview(null)
    try {
      if (!valid || !begin || !end || file.size > 1000000) throw new RangeError()
      const result = calendarImport(await file.text(), { job, country, from: begin, to: end })
      propose(result.days, result.skipped)
    } catch { setFeedback(t('dayBook.error')) }
  }
  async function apply() {
    setApplying(true)
    setFeedback('')
    try {
      if (!await form.applyDays(summary.annual)) return setFeedback(t('dayBook.saveFailed'))
      if (await draft.save({ days, applied: days })) setFeedback(t('dayBook.saved'))
    } finally { setApplying(false) }
  }
  const title = t('dayBook.calendar') + ' ' + person + ' ' + year
  const sums = [...summary.months.map((month, i) => (i + 1) + ' · ' + t('dayBook.sum', month)), year + ' · ' + t('dayBook.sum', summary.annual)]
  async function download(pdf: boolean) {
    try {
      const rows = days.map(d => [d.date, String(d.job), d.country === 'other' || d.country === 'unknown' ? t(`dayBook.${d.country}`) : d.country,
        t(`dayBook.${d.kind}`), bool(d.returned), bool(d.night)])
      const data = dayExport(year,person,t('dayBook.header'),t('dayBook.totals'),rows,summary)
      if (pdf) downloadBytes(await paperPdf(title, data.pages), 'application/pdf', title + '.pdf')
      else downloadBytes(new TextEncoder().encode(data.csv), 'text/csv', title + '.csv')
    } catch { setFeedback(t('dayBook.exportError')) }
  }
  if (draft.loading) return <Text>{t('belege.loading')}</Text>
  if (draft.unavailable) return <Button onPress={draft.reload}>{draft.error}</Button>
  const jobs: WorkDay['job'][] = fields.changed ? [1, 2] : [1]
  return <Card><View style={{ gap: theme.space.s2 }}>
    <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{title}</Text>
    <Text>{t('dayBook.explain', { year })}</Text>
    <View style={style}>{jobs.map(n => <Chip key={n} active={job === n} onPress={() => pickDay(toIsoDate(bounds(year, fields, n).start) ?? year + '-01-01', n)}>
      {t('dayBook.job', { number: n })}
    </Chip>)}</View>
    <Text>{period.start} – {period.stop} · {job === 1 ? fields.workplace : fields.secondWorkplace} {region}</Text>
    <Input value={from} testID="day-from" accessibilityLabel={t('dayBook.from')} placeholder={t('dayBook.from')} onChange={v => { setFrom(v); setPreview(null) }} />
    <Input value={to} testID="day-to" accessibilityLabel={t('dayBook.until')} placeholder={t('dayBook.until')} onChange={v => { setTo(v); setPreview(null) }} />
    {!valid && <Text>{t('dayBook.range')}</Text>}
    <Button variant="ghost" onPress={() => setShow(!show)}>{t('dayBook.showDays')}</Button>
    {show && <View style={style}>{range.map(date => {
      const selected = days.find(d => d.date === date && d.job === job)
      return <Chip key={date} active={!!selected} onPress={() => pickDay(date, job)}>
        {[toGermanDate(date), holidays.has(date) && t('dayBook.holiday'), selected && t(`dayBook.${selected.kind}`)].filter(Boolean).join(' · ')}
      </Chip>
    })}</View>}
    {days.some(d => d.job===job && d.date===begin) && <Button variant="ghost" disabled={busy}
      onPress={() => change(days.filter(d => d.job!==job || d.date!==begin))}>{t('dayBook.remove',{date:from})}</Button>}
    <Text>{t('dayBook.type')}</Text>
    <View style={style}>{dayKinds.map(k => <Chip key={k} testID={'day-kind-' + k} active={kind === k} onPress={() => setKind(k)}>{t(`dayBook.${k}`)}</Chip>)}</View>
    <Text>{t('dayBook.country')}</Text>
    <View style={style}>{(['DE','CH','other','unknown'] as const).map(c => <Chip key={c} active={country === c} onPress={() => { setCountry(c); setPreview(null) }}>
      {c === 'DE' || c === 'CH' ? c : t(`dayBook.${c}`)}
    </Chip>)}</View>
    {(['returned','night'] as const).map(k => <View key={k}>
      <Text>{t(`dayBook.${k}`)}</Text>
      <View style={style}>{choice.map(c => <Chip key={String(c)} active={(k === 'night' ? night : returned) === c} onPress={() => (k === 'night' ? setNight : setReturned)(c)}>{bool(c)}</Chip>)}</View>
    </View>)}
    {fields.changed && <Chip active={separate} onPress={() => setSeparate(!separate)}>{t('dayBook.both')}</Chip>}
    <Button disabled={!valid || busy} testID="day-add" onPress={() => record(false)}>{t('dayBook.manual')}</Button>
    <Button disabled={!valid || busy} variant="leise" onPress={() => record(true)}>{t('dayBook.pattern')}</Button>
    <ReceiptPickerButton testID="day-ics" disabled={!valid || busy} variant="leise" accept=".ics,text/calendar" onFile={file => void importFile(file)}>{t('dayBook.ics')}</ReceiptPickerButton>
    {preview && <>
      <Text>{t('dayBook.importInfo', { count: preview.days.length, skipped: preview.skipped, conflicts: proposed.conflicts.length, copies: proposed.duplicates })}</Text>
      <View style={style}>{preview.days.map((row, i) => <Chip key={i} active={preview.selected.has(i)} onPress={() => {
        const selected = new Set(preview.selected)
        if (selected.has(i)) selected.delete(i)
        else selected.add(i)
        setPreview({ ...preview, selected })
      }}>{t('dayBook.short', { day: toGermanDate(row.date), job: row.job, kind: t(`dayBook.${row.kind}`) }) + (proposed.conflicts.includes(row.date) ? ' !' : '')}</Chip>)}</View>
      <Button testID="day-stage" disabled={!pending.length || busy} onPress={() => {
        setLast(pending.filter(d => d.origin === 'ics' && !days.some(old => old.date === d.date && old.job === d.job)))
        change(proposed.days)
      }}>{t('dayBook.accept')}</Button>
      <Button variant="ghost" onPress={() => setPreview(null)}>{t('dayBook.cancel')}</Button>
    </>}
    {last.length > 0 && <Button variant="ghost" onPress={() => { change(undoImportedDays(days, last)); setLast([]) }}>{t('dayBook.undo')}</Button>}
    <DayActions {...{ year, fields, draft, busy, sums, feedback, unresolved, pickDay, apply, download, setFeedback }} />
  </View></Card>
}

function selectedRange(year:number,from:string,to:string,period:{start:string;stop:string}) {
  const begin = toIsoDate(from)
  const end = toIsoDate(to)
  const valid = !!begin && !!end && begin <= end && begin.startsWith(year + '-') && end.startsWith(year + '-') &&
    begin >= (toIsoDate(period.start) ?? 'x') && end <= (toIsoDate(period.stop) ?? '')
  const range = valid ? dates(begin, end) : []
  return { begin, end, valid, range }
}

type Actions = {
  year:number; fields: Props['form']['fields']; draft: ReturnType<typeof useYearDraft<'calendar'>>
  busy:boolean; sums:string[]; feedback:string; unresolved:string[]
  pickDay:(date:string,job:WorkDay['job'])=>void; apply:()=>Promise<void>; download:(pdf:boolean)=>Promise<void>; setFeedback:(v:string)=>void
}
function DayActions({fields, draft, busy, sums, feedback, unresolved, pickDay, apply, download, setFeedback}:Actions) {
  const { t } = useTranslation(APP_NS)
  const { days, applied } = draft.data
  const [monthly, setMonthly] = useState(false)
  return <>
    <Text>{t('dayBook.old', { first: fields.travelDays || '–', second: fields.secondTravelDays || '–', home: fields.homeOffice || '–', leave: fields.vacation || '–', sick: fields.sick || '–' })}</Text>
    <Text testID="day-total">{sums.at(-1)}</Text>
    <Button variant="ghost" onPress={() => setMonthly(!monthly)}>{t('dayBook.monthly')}</Button>
    {monthly && sums.slice(0, -1).map(s => <Text key={s}>{s}</Text>)}
    {unresolved.length > 0 && <Text>{t('dayBook.conflict')}</Text>}
    <View style={style}>{unresolved.map(date => <Chip key={date} active={false} onPress={() => pickDay(date, days.find(d => d.date === date)!.job)}>{date}</Chip>)}</View>
    {applied && (JSON.stringify(days) !== JSON.stringify(applied) || differs(fields,applied)) && <Text>{t('dayBook.changed')}</Text>}
    {draft.dirty && <Text>{t('dayBook.dirty')}</Text>}
    {!!(feedback || draft.error) && <Text accessibilityLiveRegion="polite">{draft.error || feedback}</Text>}
    <Button testID="day-save" disabled={draft.blocked || busy || !draft.dirty} onPress={async () => { if (await draft.save()) setFeedback(t('dayBook.saved')) }}>{t('dayBook.commit')}</Button>
    {(draft.dirty || !!draft.error) && <Button variant="ghost" onPress={draft.reload}>{t('dayBook.reset')}</Button>}
    <Button testID="day-apply" disabled={draft.dirty || draft.blocked || busy || !days.length || !!unresolved.length} onPress={() => void apply()}>{t('dayBook.confirm')}</Button>
    <View style={style}>{[true, false].map(pdf => <Button key={String(pdf)} variant="leise" disabled={draft.dirty || busy || !!unresolved.length || !days.length} onPress={() => void download(pdf)}>{t(pdf ? 'dayBook.pdf' : 'dayBook.csv')}</Button>)}</View>
  </>
}

function differs(fields:Props['form']['fields'], applied:WorkDay[]) {
  const {annual} = attendance(applied)
  return [fields.travelDays,fields.homeOffice,fields.vacation,fields.sick,fields.secondTravelDays].slice(0,fields.changed ? 5 : 4)
    .some((value,i) => !value.trim() || Number(value) !== [annual.first,annual.home,annual.leave,annual.sick,annual.second][i])
}
