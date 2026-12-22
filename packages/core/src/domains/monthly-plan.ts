import { asCents, asRappen, convertRappen, roundCentsRatio, type Cents, type Rappen } from '../common/cents'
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
  const percent = row.source === 'bonus' || row.source === 'annual' ? 100 : row.percent
  const scaled = roundCentsRatio(BigInt(units) * BigInt(days * percent), BigInt(duration * 100))
  return 'cent' in pay ? scaled : convertRappen(asRappen(scaled), pay.rate!)
}

function sliceMonth(year: number, month: number, rows: PlannedIncome[]) {
  const end = new Date(Date.UTC(year, month, 0))
  const to = end.toISOString().slice(0, 10)
  const from = to.slice(0, 8) + '01'
  const duration = end.getUTCDate()
  const active = rows.filter(r => r.source !== 'annual' && r.to >= from && r.from <= to)
  const regular = active.filter(r => r.source !== 'bonus').sort((a,b) => a.from.localeCompare(b.from))
  if (regular.some((row, i) => i > 0 && regular[i - 1]!.to >= row.from)) return { amount: null, projected: false, issue: 'overlap' as const }
  let projected = false
  if (!regular.length) {
    const latest = rows.filter(r => r.source === 'actual' && r.to < from).sort((a,b) => b.to.localeCompare(a.to))[0]
    if (latest) {
      projected = true
      active.push({ ...latest, from, to })
    }
  }
  const amounts = active.map(r => {
    if (r.source === 'bonus') return asEuro(r)
    const days = 1 + (Date.parse(r.to < to ? r.to : to) - Date.parse(r.from > from ? r.from : from)) / 86400000
    return asEuro(r, days, duration)
  })
  const missing = amounts.some(a => a == null)
  return { amount: missing ? null : sum(amounts.map(n => n ?? 0)), projected, issue: missing ? 'rate' as const : null }
}

/** @pure-helper Annual evidence overrides assumptions of its income type. Full-time pay is weighted once. */
export function planIncome(year: number, inputs: readonly PlannedIncome[]) {
  const months = Array.from({ length: 12 }, () => ({ amount: asCents(0), projected: false }))
  const issues = new Set<string>()
  const annual: Partial<Record<IncomeKind, Cents>> = {}
  if (!inputs.length) issues.add('missing')
  for (const kind of planningKinds) {
    const rows = inputs.filter(r => r.kind === kind)
    if (!rows.length) continue
    if (rows.some(r => !isIsoDate(r.from) || !isIsoDate(r.to) || r.from > r.to || !r.from.startsWith(year + '-') || !r.to.startsWith(year + '-') ||
        (r.source === 'bonus' && r.from !== r.to))) { issues.add('dates'); continue }
    const proof = rows.filter(r => r.source === 'annual')
    if (proof.length) {
      const amount = asEuro(proof[0]!)
      if (proof.length > 1) issues.add('overlap')
      else if (amount === null) issues.add('rate')
      else annual[kind] = amount
      continue
    }
    const figures = months.map((month, i) => {
      const slice = sliceMonth(year, i + 1, rows)
      if (slice.issue) issues.add(slice.issue)
      month.amount = asCents(month.amount + (slice.amount ?? 0))
      if (slice.projected) month.projected = true
      return slice.amount ?? 0
    })
    annual[kind] = sum(figures)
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
