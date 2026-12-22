import { formatNumberIn } from '../../i18n/localeFormat'
import { useState } from 'react'
import { View, Text } from 'react-native'
import { Button, Card, Chip, Input, useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import type { YearPreviewDto } from '@steuereule/api-client'
import { asCents, centsFromEuro, changeSalary, euroFromCents, exactCentsFromText, asRappen, formatEuroCents, majorText,
  planningKinds, projectHousehold, toGermanDate, toIsoDate, type Cents, type MonthlyPlan, type PlannedIncome, type PlanningPerson } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { useYearDraft } from '../shared/useYearDraft'

type Props = { preview: YearPreviewDto; refresh: () => void }
type Draft = ReturnType<typeof useYearDraft<'plan'>>
type Scenario = { row: PlannedIncome; month: number; snapshot: string }
const empty: MonthlyPlan = { income: [], rates: [], saved: asCents(0) }
const amount = (n: Cents) => formatEuroCents(euroFromCents(n))
const band = (b: { from: Cents; to: Cents }) => b.from === b.to ? amount(b.from) : amount(b.from) + ' … ' + amount(b.to)
const inCents = (b: { from: number; to: number }) => ({ from: centsFromEuro(b.from), to: centsFromEuro(b.to) })
const rowStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const
const inputText = (n: number) => majorText(n).replace('.', ',')
function read(s: string) {
  if (!/^\d{1,9}([,.]\d{1,2})?$/.test(s.trim())) return null
  return exactCentsFromText(s.trim().replace(',', '.'))
}
function dateIn(s: string, year: number) {
  const iso = toIsoDate(s)
  return iso?.startsWith(year + '-') ? iso : null
}

export default function MonthlyPlanner(props: Props) {
  const first = useYearDraft(props.preview.taxYear, 'A', 'plan', empty)
  if (props.preview.planning?.people.some(p => p.person === 'B')) return <WithPartner {...props} first={first} />
  return <Editor {...props} drafts={[first]} />
}

function WithPartner(props: Props & { first: Draft }) {
  const second = useYearDraft(props.preview.taxYear, 'B', 'plan', empty)
  return <Editor {...props} drafts={[props.first, second]} />
}

function Editor({ preview, refresh, drafts }: Props & { drafts: Draft[] }) {
  const { t, i18n } = useTranslation(APP_NS)
  const theme = useTheme()
  const [invalidSaved, setInvalidSaved] = useState(false)
  const [index, select] = useState(0)
  const [variant, simulate] = useState<Scenario | null>(null)
  const draft = drafts[index]!
  const { data } = draft
  const { planning, estimate, taxYear: year } = preview
  const style = { ...theme.type.body, color: theme.color.tinte }
  if (!planning || drafts.some(d => d.loading)) return <Text style={style}>{t('vorschau.laden')}</Text>
  const reload = () => { setInvalidSaved(false); drafts.forEach(d => d.reload()); simulate(null); refresh() }
  const problem = drafts.find(d => d.error)
  if (problem || drafts.some((d,i) => d.revision !== planning.people[i]?.revision)) return <Card variant="default">
    <Text style={style} accessibilityRole="alert">{problem?.error || t('monthly.stale')}</Text>
    <Button onPress={reload}>{t('monthly.reload')}</Button>
  </Card>
  const entries: PlanningPerson[] = planning.people.map(({person, gaps, evidence}, i) => ({
    person, gaps, plan: drafts[i]!.data, evidence: evidence.map(({amountEur, ...rest}) => ({...rest, cent: centsFromEuro(amountEur)})),
  }))
  const base = estimate.result && estimate.taxableIncome ? { joint: !!estimate.jointAssessment, included: centsFromEuro(planning.includedEur),
    taxable: inCents(estimate.taxableIncome), balance: inCents(estimate.result) } : undefined
  const selected = entries[index]!
  const snapshot = JSON.stringify([entries, base, index, preview.asOf])
  const result = projectHousehold(year, entries, planning.remaining, base)
  const modified = variant && variant.snapshot === snapshot ? projectHousehold(year, entries.map((entry,i) => i !== index ? entry :
    { ...entry, plan: { ...data, income: changeSalary(year, data.income, variant.month, variant.row) } }), planning.remaining, base) : null
  return <Card variant="default">
    <View style={{ gap: theme.space.s3 }}>
      <Text style={style}>{t('monthly.intro', { date: toGermanDate(preview.asOf) })}</Text>
      <View style={rowStyle}>{entries.map((p,i) => <Chip key={p.person} active={i === index} onPress={() => { if (invalidSaved) return; simulate(null); select(i) }}>{p.person}</Chip>)}</View>
      {selected.evidence.map(e => <Text style={style} key={e.kind}>{t(`monthly.${e.kind}`)} · {amount(e.cent)} · {t(e.prior ? 'monthly.prior' : 'monthly.proof', {year: e.prior ? year - 1 : year})}
        {e.rate ? ' · ' + formatNumberIn(i18n.language,e.rate,{maximumFractionDigits:8}) + ' EUR/CHF · ' + e.rateSource + ' · ' + e.rateMonth : ''}</Text>)}
      <Income key={index} year={year} data={data} change={draft.change} onTry={(month, row) => simulate({ month, row, snapshot })}
        locked={selected.evidence.some(e => !e.prior && e.kind === 'wage') || data.income.some(e => e.kind === 'wage' && e.source === 'annual')} />
      <Text style={style}>{t('monthly.credit', { included: amount(result.included) })}</Text>
      <Payments invalid={setInvalidSaved} key={'pay' + index + '-' + draft.revision} year={year} data={data} change={draft.change} />
      <Text style={style}>{t('monthly.limits')}</Text>
      {!invalidSaved && <View style={rowStyle}>
        <Summary result={result} index={index} title={t('monthly.base')} year={year} />
        {variant && modified && <Summary result={modified} index={index} year={year} alternative
          title={t('monthly.variant', { date: variant.month + '/' + year }) + ' · ' + describe(variant.row,i18n.language)} />}
      </View>}
      {variant && !modified && <Text style={style} accessibilityRole="alert">{t('monthly.stale')}</Text>}
      {variant && <Button variant="ghost" testID="plan-discard" onPress={() => simulate(null)}>{t('monthly.discard')}</Button>}
      {draft.dirty && <Text style={style}>{t('monthly.pending')}</Text>}
      <Button testID="plan-save" disabled={invalidSaved || draft.blocked || !draft.dirty} onPress={async () => { if (await draft.save()) { simulate(null); refresh() } }}>{t('monthly.save')}</Button>
      <Button variant="ghost" disabled={draft.busy} onPress={reload}>{t('monthly.reload')}</Button>
    </View>
  </Card>
}

function describe(r: PlannedIncome,language:string) {
  const pay = 'cent' in r.pay ? inputText(r.pay.cent) + ' EUR' : inputText(r.pay.rappen) + ' CHF × ' + (r.pay.rate ? formatNumberIn(language,r.pay.rate,{maximumFractionDigits:8}) : '–')
  return r.job + ' · ' + pay + ' · ' + r.percent + ' %'
}

function Summary({result, index, year, alternative, title}: {result: ReturnType<typeof projectHousehold>; index: number; year: number; alternative?: boolean; title: string}) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const body = { ...theme.type.body, color: theme.color.tinte }
  const p = result.people[index]!
  const r = result.reserve
  return <View style={{ flexGrow: 1, flexBasis: 240, gap: theme.space.s1 }} testID={alternative ? 'plan-alternative' : 'plan-current'}>
    <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{title}</Text>
    {p.issues.map(key => <Text style={body} key={key}>{t(`monthly.${key}`)}</Text>)}
    {p.total !== null && <>
      {p.months.map((m,i) => m.amount !== 0 && <Text key={i} style={body}>{i+1}/{year} · {amount(m.amount)} {m.projected ? t('monthly.projected') : ''}</Text>)}
      <Text style={body}>{t('monthly.annual')} · {amount(p.total)}</Text>
    </>}
    {r ? <View testID={alternative ? 'plan-other-reserve' : 'plan-reserve'}>
      <Text style={body}>{t('monthly.totals',{ paid: amount(r.paid), open: amount(r.open), saved: amount(result.saved) })}</Text>
      <Text style={body}>{t('monthly.residual',{amount: band(r.remainingBalance)})}</Text>
      <Text style={body}>{t('monthly.need',{ amount: band(r.need), n: r.months.length })}</Text>
      {!r.need.to || !r.months.length ? <Text style={body}>{t(!r.need.to ? 'monthly.covered' : 'monthly.noMonths')}</Text>
        : r.months.map((m,i) => <Text key={i} style={body}>{13 - r.months.length + i}/{year} · {amount(m)}</Text>)}
    </View> : <Text style={body}>{t('monthly.noResult')}</Text>}
  </View>
}

type Edit = { year: number; data: MonthlyPlan; change: Draft['change'] }
function Income({ year, data, change, onTry, locked }: Edit & { onTry: (month: number,row: PlannedIncome) => void; locked: boolean }) {
  const { t, i18n } = useTranslation(APP_NS)
  const theme = useTheme()
  const style = { ...theme.type.body, color: theme.color.tinte }
  const [kind, setKind] = useState<PlannedIncome['kind']>('wage')
  const [source, setSource] = useState<PlannedIncome['source']>('plan')
  const [chf, swiss] = useState(false)
  const [documented, document] = useState(false)
  const [fields, set] = useState({ from: '01.01.' + year, until: '31.12.' + year, pay: '', percent: '100', job: '1', rateLabel: '' })
  const [error, fail] = useState(false)
  const field = (name: keyof typeof fields) => {
    const label = t(`monthly.${name}`, { currency: chf ? 'CHF' : 'EUR' })
    return <Input testID={'plan-' + name} value={fields[name]} onChange={v => set({...fields,[name]:v})} placeholder={label} accessibilityLabel={label} />
  }
  const regular = source === 'actual' || source === 'plan'
  function apply(sim: boolean) {
    const from = source === 'annual' ? year + '-01-01' : dateIn(fields.from, year)
    const to = source === 'bonus' ? from : source === 'annual' || sim ? year + '-12-31' : dateIn(fields.until, year)
    const cash = read(fields.pay)
    const percent = regular && kind === 'wage' ? Number(fields.percent) : 100
    const rate = fields.rateLabel ? Number(fields.rateLabel.replace(',','.')) : null
    if (!from || !to || from > to || cash === null || !fields.job.trim() || fields.job.length > 60 ||
        !Number.isInteger(percent) || percent > 100 || percent < 0 || !fields.percent.trim() ||
        (chf && rate !== null && (!Number.isFinite(rate) || rate < 0.01 || rate > 10))) return fail(true)
    const row: PlannedIncome = {from, to, kind, source, percent, job: fields.job.trim(), pay: chf ?
      { rappen: asRappen(cash), rate, rateSource: documented ? 'document' : 'model' } : {cent: cash}}
    fail(false)
    if (sim) return onTry(Number(from.slice(5,7)), row)
    change({...data, income: [...data.income, row]})
    set({...fields,pay:''})
  }
  return <>
    {data.income.map((r,i) => <View key={i}>
      <Text style={style}>{t(`monthly.${r.kind}`)} · {t(`monthly.${r.source}`)} · {toGermanDate(r.from)} – {toGermanDate(r.to)} · {describe(r,i18n.language)}
        {'rappen' in r.pay && ' · ' + t(`monthly.${r.pay.rateSource}`)}</Text>
      <Button variant="ghost" onPress={() => change({...data,income:data.income.filter((_,n) => n !== i)})}>{t('monthly.remove')}</Button>
    </View>)}
    <View style={rowStyle}>{planningKinds.map(k => <Chip key={k} active={k===kind} onPress={() => setKind(k)}>{t(`monthly.${k}`)}</Chip>)}</View>
    <View style={rowStyle}>{(['actual','plan','annual','bonus'] as const).map(s => <Chip key={s} active={s===source} onPress={() => setSource(s)}>{t(`monthly.${s}`)}</Chip>)}</View>
    {field('job')}{source !== 'annual' && field('from')}{regular && field('until')}
    <View style={rowStyle}>{['EUR','CHF'].map(s => <Chip key={s} active={(s==='CHF')===chf} onPress={() => swiss(s==='CHF')}>{s}</Chip>)}</View>
    {regular && kind === 'wage' && <Text style={style}>{t('monthly.period')}</Text>}
    {field('pay')}{regular && kind === 'wage' && field('percent')}
    {chf && <>{field('rateLabel')}<Chip active={documented} onPress={() => document(!documented)}>{t(documented ? 'monthly.document' : 'monthly.model')}</Chip></>}
    {error && <Text style={style} accessibilityRole="alert">{t('monthly.invalid')}</Text>}
    <Button testID="plan-add" variant="leise" onPress={() => apply(false)}>{t('monthly.add')}</Button>
    {regular && kind === 'wage' && !locked && <>
      <Text style={style}>{t('monthly.simulation')}</Text>
      <Button testID="plan-try" variant="ghost" onPress={() => apply(true)}>{t('monthly.try')}</Button>
    </>}
  </>
}

function Payments({year, data, change, invalid}: Edit & { invalid: (value: boolean) => void }) {
  const {t} = useTranslation(APP_NS)
  const theme = useTheme()
  const style = { ...theme.type.body, color: theme.color.tinte }
  const [fields, set] = useState({ due: '', set: '', paid: '' })
  const [saved, saving] = useState(inputText(data.saved))
  const [index, edit] = useState<number | null>(null)
  const [error, fail] = useState(false)
  function apply() {
    const due = dateIn(fields.due,year)
    const paid = read(fields.paid)
    const fixed = read(fields.set)
    if (!due || paid === null || fixed === null) return fail(true)
    const rates = [...data.rates]
    rates[index ?? rates.length] = { due, paid, set: fixed }
    change({...data,rates})
    edit(null); fail(false); set({due:'',set:'',paid:''})
  }
  return <>
    {data.rates.map((r,i) => <View key={i}>
      <Text style={style}>{toGermanDate(r.due)} · {amount(r.paid)} / {amount(r.set)}</Text>
      <Button variant="ghost" onPress={() => {edit(i); set({due:toGermanDate(r.due)!,set:inputText(r.set),paid:inputText(r.paid)})}}>{t('monthly.edit')}</Button>
      <Button variant="ghost" disabled={index !== null} onPress={() => change({...data,rates:data.rates.filter((_,n) => i!==n)})}>{t('monthly.remove')}</Button>
    </View>)}
    {(['due','set','paid'] as const).map(k => <Input key={k} testID={'plan-' + k} accessibilityLabel={t(`monthly.${k}`)} placeholder={t(`monthly.${k}`)}
      value={fields[k]} onChange={v => set({...fields,[k]:v})} />)}
    <Button testID="plan-rate" variant="leise" onPress={apply}>{t('monthly.addRate')}</Button>
    <Text style={style}>{t('monthly.saved')}</Text>
    <Input testID="plan-saved" accessibilityLabel={t('monthly.saved')} value={saved} onChange={v => {
      saving(v)
      const n = read(v)
      invalid(n === null)
      if (n !== null) change({...data,saved:n})
    }} />
    {(error || read(saved) === null) && <Text accessibilityRole="alert" style={style}>{t('monthly.invalid')}</Text>}
  </>
}
