import { FULL_PERCENT, asCents, asRappen, convertRappen, roundCentsRatio, type Cents, type Rappen } from '../common/cents'
import { isIsoDate } from '../common/dates'
import { tariffForCents } from '../common/tariff-charge'
import { isSupportedIncomeTaxYear } from '../math/tarif'

export const planningKinds = ['wage', 'rent', 'pension', 'business'] as const
type IncomeKind = typeof planningKinds[number]
export type PlannedIncome = {
  from: string; to: string; kind: IncomeKind; job: string
  source: 'actual' | 'plan' | 'annual' | 'bonus'
  pay: { cent: Cents } | { rappen: Rappen; rate: number | null; rateSource: 'model' | 'document' }
  percent: number
}
export type PaymentRate = { due: string; set: Cents; paid: Cents }
export type MonthlyPlan = { income: PlannedIncome[]; rates: PaymentRate[]; saved: Cents }
type Band = { from: Cents; to: Cents }
const sum = (values: number[]) => asCents(values.reduce((a, b) => a + b, 0))

function asEuro(row: PlannedIncome, days = 1, duration = 1) {
  const { pay } = row
  if ('rappen' in pay && (!pay.rate || !Number.isFinite(pay.rate) || pay.rate <= 0)) return null
  const units = 'cent' in pay ? pay.cent : pay.rappen
  const percent = row.source === 'bonus' || row.source === 'annual' ? FULL_PERCENT : row.percent
  const scaled = roundCentsRatio(BigInt(units) * BigInt(days * percent), BigInt(duration * FULL_PERCENT))
  return 'cent' in pay ? scaled : convertRappen(asRappen(scaled), pay.rate!)
}

type Period = PlannedIncome & { certified?: boolean }
const fullYear = (row: PlannedIncome) => row.from.endsWith('-01-01') && row.to.endsWith('-12-31')
function adjacent(date: string, offset: -1 | 1) {
  const day = new Date(date)
  day.setUTCDate(day.getUTCDate() + offset)
  return day.toISOString().slice(0, 10)
}

// A partial certificate supersedes only the intersection of its dates with
// this job's pay. Preserve other dates, including one-off payments.
function outsideCertificate(row: PlannedIncome, proof: PlannedIncome): PlannedIncome[] {
  if (row.job !== proof.job || row.to < proof.from || row.from > proof.to) return [row]
  return [
    ...(row.from < proof.from ? [{...row,to:adjacent(proof.from,-1)}] : []),
    ...(row.to > proof.to ? [{...row,from:adjacent(proof.to,1)}] : []),
  ]
}

function employmentPeriods(rows: PlannedIncome[], proofs: PlannedIncome[]): Period[] {
  let periods = rows.filter(r=>r.source !== 'annual')
  const paid: Period[] = []
  for (const proof of proofs) {
    if (fullYear(proof)) {
      // A full-year amount has no information about the month of a switch.
      for (const r of periods) if (r.job === proof.job) paid.push({...r,certified:true})
      periods = periods.filter(r=>r.job !== proof.job)
    } else {
      periods = periods.flatMap(r=>outsideCertificate(r,proof))
      paid.push({...proof,source:'plan',certified:true})
    }
  }
  return [...periods,...paid]
}

function sliceMonth(year: number, month: number, rows: Period[], prior?: Cents) {
  const end = new Date(Date.UTC(year, month, 0))
  const to = end.toISOString().slice(0, 10)
  const from = to.slice(0, 8) + '01'
  const duration = end.getUTCDate()
  const active = rows.filter(r => !r.certified && r.to >= from && r.from <= to)
  const regular = active.filter(r => r.source !== 'bonus').sort((a,b) => a.from.localeCompare(b.from))
  if (regular.some((row, i) => i > 0 && regular[i - 1]!.to >= row.from)) return { amount: null, projected: false, issue: 'overlap' as const }
  let projected = false
  // A certificate replaces amounts, not employment dates. Keep its periods in
  // the timeline so the previous job cannot be projected into an already paid month.
  const occupied = rows.some(r => r.certified && r.source !== 'bonus' && r.to >= from && r.from <= to)
  if (!regular.length && !occupied) {
    const latest = rows.filter(r => (r.source === 'actual' || r.source === 'plan') && r.to < from).sort((a,b) => b.to.localeCompare(a.to))[0]
    if (latest?.source === 'actual' && !latest.certified) {
      projected = true
      active.push({ ...latest, from, to })
    } else if (prior !== undefined) {
      projected = true
      const part = Math.trunc(prior / 12)
      const cent = asCents(part + (month <= Math.abs(prior % 12) ? Math.sign(prior) : 0))
      active.push({kind:'wage',job:'–',source:'plan',pay:{cent},percent:FULL_PERCENT,from,to})
    }
  }
  const amounts = active.map(r => {
    if (r.source === 'bonus') return asEuro(r)
    const days = 1 + Number((r.to < to ? r.to : to).slice(-2)) - Number((r.from > from ? r.from : from).slice(-2))
    return asEuro(r, days, duration)
  })
  const missing = amounts.some(a => a == null)
  return { amount: missing ? null : sum(amounts.map(n => n ?? 0)), projected, issue: missing ? 'rate' as const : null }
}

/** @pure-helper Annual evidence overrides assumptions of its income type. Full-time pay is weighted once. */
export function planIncome(year: number, inputs: readonly PlannedIncome[], fallback: Partial<Record<IncomeKind,Cents>> = {}) {
  const months = Array.from({ length: 12 }, () => ({ amount: asCents(0), projected: false }))
  const issues = new Set<string>()
  const annual: Partial<Record<IncomeKind, Cents>> = {}
  if (!inputs.length && !Object.keys(fallback).length) issues.add('missing')
  for (const kind of planningKinds) {
    const rows = inputs.filter(r => r.kind === kind)
    if (!rows.length && fallback[kind] === undefined) continue
    if (rows.some(r => !isIsoDate(r.from) || !isIsoDate(r.to) || r.from > r.to || !r.from.startsWith(year + '-') || !r.to.startsWith(year + '-') ||
        (r.source === 'bonus' && r.from !== r.to))) { issues.add('dates'); continue }
    const proof = rows.filter(r => r.source === 'annual')
    const overlap = proof.some((a,i) => proof.slice(i+1).some(b=>a.job===b.job && a.from<=b.to && a.to>=b.from))
    const confirmed = proof.map(r => asEuro(r))
    if (overlap) issues.add('overlap')
    if (confirmed.includes(null)) issues.add('rate')
    const periods = employmentPeriods(rows,proof)
    const figures = months.map((month, i) => {
      const slice = sliceMonth(year, i + 1, periods, proof.length ? undefined : fallback[kind])
      if (slice.issue) issues.add(slice.issue)
      month.amount = asCents(month.amount + (slice.amount ?? 0))
      if (slice.projected) month.projected = true
      return slice.amount ?? 0
    })
    annual[kind] = sum([...figures,...confirmed.map(n => n ?? 0)])
  }
  return { months, annual, total: issues.size ? null : sum(Object.values(annual)), issues: [...issues] }
}

/** @pure-helper Change future regular pay on one person's plan. Bonuses and annual proof stay independent. */
export function changeSalary(year: number, rows: readonly PlannedIncome[], month: number, replacement: PlannedIncome) {
  const from = year + '-' + String(month).padStart(2, '0') + '-01'
  const prior = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10)
  const keep = rows.flatMap(row => {
    if (row.kind !== 'wage' || row.source === 'bonus' || row.source === 'annual' || row.to < from) return [row]
    return row.from >= from ? [] : [{ ...row, to: prior }]
  })
  const next: PlannedIncome = { ...replacement, kind: 'wage', source: 'plan', from, to: year + '-12-31' }
  return [...keep, next]
}

/** @pure-helper A private reserve never changes a payment. Derive a schedule from the signed balance after prior credits. */
export function reserveSchedule(input: { balance: Band | null; included: Cents; saved: Cents; rates: readonly PaymentRate[]; remaining: number }) {
  if (!input.balance) return null
  const paid = sum(input.rates.map(p => p.paid))
  const open = sum(input.rates.map(p => Math.max(0, p.set - p.paid)))
  const paidDelta = paid - input.included
  const end = (balance: Cents) => asCents(balance + paidDelta + open)
  const remainingBalance = { from: end(input.balance.from), to: end(input.balance.to) }
  const needFor = (balance: Cents) => asCents(Math.max(0, open + Math.max(0, -balance) - input.saved))
  const need = { from: needFor(remainingBalance.to), to: needFor(remainingBalance.from) }
  const n = Math.min(12, Math.max(0, input.remaining))
  const months = Array.from({ length: n }, (_, i) => asCents(Math.floor(need.to / n) + Number(i < need.to % n)))
  return { paid, open, remainingBalance, need, months }
}

/** @pure-helper Marginal tariff sensitivity only, never a new assessment. Withholding and deductions remain unchanged. */
export function planBalance(year: number, joint: boolean, balance: Band, taxable: Band, delta: Cents): Band | null {
  if (!isSupportedIncomeTaxYear(year)) return null
  const charge = tariffForCents(joint ? 'zusammen' : 'einzel', year)
  const effects = [taxable.from, taxable.to].map(value => charge(value) - charge(value + delta))
  return { from: asCents(balance.from + Math.min(...effects)), to: asCents(balance.to + Math.max(...effects)) }
}

export type AnnualFigure = { kind: IncomeKind; cent: Cents; prior: boolean; currency?:'EUR'|'CHF'|'both'; rate?: number; rateMonth?: string; rateSource?: string }
export type PlanningPerson = { person: 'A' | 'B'; evidence: AnnualFigure[]; gaps: string[]; plan: MonthlyPlan }
export type PlanningBase = { joint: boolean; balance: Band; taxable: Band; included: Cents }

function projectPerson(year: number, entry: PlanningPerson) {
  const { person, evidence, plan } = entry
  const rows = [...plan.income]
  const gaps = [...entry.gaps]
  const fallback: Partial<Record<IncomeKind,Cents>> = {}
  for (const proof of evidence) {
    if (proof.prior) { fallback[proof.kind] = proof.cent; continue }
    const replaces = (r:PlannedIncome) => proof.kind !== 'wage' || (proof.currency === 'both' ||
      (proof.currency ?? 'EUR') === ('cent' in r.pay ? 'EUR' : 'CHF'))
    const matching = rows.filter(r=>r.kind===proof.kind && replaces(r))
    const jobs = new Set(matching.map(r=>r.job))
    const actual = new Set(matching.filter(r=>r.source==='actual' || r.source==='annual').map(r=>r.job))
    // A currency is not an employer. A later plan for a different job survives the
    // certificate. If there are several possible matches, require explicit reconciliation.
    if (proof.kind === 'wage' && jobs.size > 1 && proof.currency !== 'both' && actual.size !== 1) {
      gaps.push('jobProof')
      continue
    }
    const restrict = proof.kind === 'wage' && jobs.size > 1 && proof.currency !== 'both'
    for (const row of matching) if (!restrict || actual.has(row.job)) {
      const i = rows.indexOf(row)
      if (row.source !== 'annual') rows[i] = {...row,job:''}
      else if (fullYear(row)) rows.splice(i,1)
      else rows[i] = {...row,job:'',source:'plan'}
    }
    rows.push({ kind: proof.kind, pay: { cent: proof.cent }, job: '', percent: FULL_PERCENT,
      from: year + '-01-01', to: year + '-12-31', source: 'annual' })
  }
  const estimate = planIncome(year, rows, fallback)
  const base = (kind: IncomeKind) => evidence.find(e => e.kind === kind)?.cent ?? 0
  const delta = (kind: IncomeKind) => (estimate.annual[kind] ?? 0) - base(kind)
  if (delta('pension')) gaps.push('pensionTax')
  if (delta('business')) gaps.push('businessTax')
  const total = entry.gaps.length || gaps.includes('jobProof') ? null : estimate.total
  return { person, ...estimate, total, issues: [...gaps, ...estimate.issues], delta: asCents(delta('wage') + delta('rent')) }
}

/** @pure-helper One projection for screen and read-only reports, incorporating the case's credits exactly once. */
export function projectHousehold(year: number, entries: PlanningPerson[], remaining: number, base?: PlanningBase) {
  const people = entries.map(person => projectPerson(year, person))
  const delta = sum(people.map(person => person.delta))
  const uncertain = people.some((p, i) => p.issues.length && (entries[i]!.plan.income.length || entries[i]!.gaps.length))
  const balance = !base || uncertain ? null : delta === 0 ? base.balance : planBalance(year, base.joint, base.balance, base.taxable, delta)
  const saved = sum(entries.map(e => e.plan.saved))
  const rates = entries.flatMap(e => e.plan.rates)
  const included = base?.included ?? asCents(0)
  // Without an explicit replacement list keep payments already included in the running estimate.
  if (!rates.length && included) rates.push({ due: year + '-01-01', set: included, paid: included })
  const reserve = reserveSchedule({ balance, included, saved, rates, remaining })
  return { people, delta, balance, reserve, saved, included }
}
