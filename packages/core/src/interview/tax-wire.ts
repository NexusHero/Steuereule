import { decomposeProvenanceKey } from './marking'
import { fieldUnit, minorAmount, readWireAmount, toWireAmount, type MoneyUnit } from './money'

// The v1 paths and generated view models stay stable for installed applications. New
// clients negotiate the integer representation in both directions. No inference by size.
const masks = new Map([
  ['lstb', 'lstb'], ['lstb-zeilen', 'lstb'], ['lstb-kirchensteuer', 'lstb'], ['lstb-zuschuesse', 'lstb'],
  ['ch-lohnausweis', 'chLohnausweis'], ['rente', 'rente'], ['interview', 'interview'], ['kapital', 'kapital'],
  ['vermietung', 'vermietung'], ['kinder', 'kind'], ['arbeitsweg', 'commute'], ['bescheid', 'assessment'],
  ['vorauszahlungen', 'vorauszahlung'],
])
const reports = new Set(['cockpit', 'steuerschaetzung', 'bestaetigung', 'advisor', 'vorschau', 'veranlagungsartenvergleich',
  'steuerklassenvergleich', 'eulen-karten', 'lohnsteuer-freibetrag', 'uebernahme', 'belegabruf'])
const totals = new Set([
  'commuterAllowance', 'childBenefitSum', 'totalAllowance', 'swissFamilyAllowanceSum', 'differentialChildBenefitSum',
  'zuschussKv', 'flatRateTax', 'personal', 'remainingZvE', 'remainingZvEFrom', 'saversAllowance', 'saverAllowance',
  'werbungskosten', 'specialExpenses', 'anrechnung', 'prepayments', 'withheld', 'single', 'joint', 'delta',
  'appealOutcomeAmount', 'einnahmen', 'declared', 'assessed', 'calculated', 'difference', 'refundEffect',
  'singleEffectsSum', 'totalRefundEffect', 'refund', 'backPayment', 'averageBackPayment', 'bookValue', 'bookValueEnd',
  'allowanceLimit', 'allowanceUsed', 'aboveAllowance', 'upperLimit', 'zveA', 'zveB', 'vorsorgeaufwand',
])
const historyAmounts = new Set([
  'declaredRefund', 'assessedRefund', 'lastAmount', 'currentAmount', 'singleTax', 'jointTax', 'jointSaving',
  'pauschbetrag', 'fahrtweg', 'homeoffice', 'arbeitsmittel', 'sonstiges', 'annual', 'depreciation', 'taxablePart',
  'refundDifference', 'taxAtNewTariff', 'taxRaised', 'allowance', 'cap', 'entered', 'room',
  'grossWage', 'workExpenses', 'average', 'income', 'median', 'excess', 'taxSaved', 'absolute', 'sum',
])
const wageTaxFigures = new Set([
  'grossA', 'grossB', 'gross', 'net', 'socialContributions', 'wageTax', 'churchTax', 'incomeTax',
  'solidaritySurcharge', 'total', 'settlement', 'withheldPerYear',
])
const nonMoneyFigures = new Set(['effective', 'marginal', 'nettoQuote', 'percentRange'])
const textAmounts = new Set(['depreciationStatement', 'umlagen', 'schuldzinsen'])
const ranges = new Set(['incomeTax', 'result', 'taxableIncome', 'provision', 'due', 'saving', 'expectedTax', 'uncertainty', 'range', 'effect', 'absoluteRange', 'jointSavingRange', 'estimateBeforeAssessment', 'sum'])
const draftFields = new Set(['value', 'newValue', 'previousValue', 'expectedPreviousValue', 'suggestedValue', 'appliedValue'])
const companion = new Set(['companionFields', 'companionExpectedValues'])
type Dict = Record<string, unknown>
type Target = { screen: string; field: string; text: boolean }
type Context = { percent?: boolean; route: string; parent: string; target: Target; depth: number }

function pathOf(url: string) {
  const clean = url.split('?')[0]!
  if (clean === '/v1/belege/parse') return ['parse']
  if (clean === '/v1/verlauf') return ['verlauf']
  const match = /^\/v1\/steuerjahre\/\d{4}\/(.+)$/.exec(clean)
  return match?.[1]?.split('/') ?? []
}

function targetOf(obj: Dict, { target, route, parent }: Context): Target {
  if (parent === 'undoSnapshot' && typeof obj.key === 'string') {
    const { screen, field } = decomposeProvenanceKey(obj.key)
    return { screen, field, text: true }
  }
  if (typeof obj.screen === 'string' && typeof obj.field === 'string') return { screen: obj.screen, field: obj.field, text: true }
  if (typeof obj.suggestedScreen === 'string' && typeof obj.suggestedField === 'string') return { screen: obj.suggestedScreen, field: obj.suggestedField, text: true }
  if (route === 'interview' && typeof obj.questionId === 'string') return { screen: 'interview', field: obj.questionId, text: true }
  if (parent === 'fields' || parent === 'positions') {
    const field = obj.id ?? obj.field
    if (typeof field === 'string') return { ...target, field }
  }
  return target
}

function reportUnit(key: string, context: Context): MoneyUnit | undefined {
  const { parent, route } = context
  if (route === 'verlauf') {
    if (historyAmounts.has(key) || key === 'value' || key === 'result') return 'cent'
  }
  if (route === 'steuerklassenvergleich' && wageTaxFigures.has(key)) return 'cent'
  if (route === 'cockpit' && parent === 'byPerson' && (key === 'a' || key === 'b')) return 'cent'
  if (route === 'cockpit' && parent === 'status' && ['from', 'to', 'value', 'sum', 'unconfirmedSum'].includes(key)) return 'cent'
  if (route === 'vermietung' && key === 'depreciation' && parent === 'status') return 'cent'
  if (parent === 'calculation' && key === 'amount') return 'cent'
  if (key === 'from' || key === 'to') {
    if (route === 'advisor' && parent === '') return 'cent'
    if (route === 'lohnsteuer-freibetrag' && (parent === 'annual' || parent === 'monthly')) return 'cent'
  }
  return undefined
}

function unitFor(key: string, context: Context): MoneyUnit | undefined {
  const { parent, target, route } = context
  if (route === 'verlauf' && context.percent) return undefined
  const report = reportUnit(key, context)
  if (report) return report
  if (draftFields.has(key)) return fieldUnit(target.screen, target.field)
  if (parent === 'answers') return fieldUnit('interview', key)
  if (companion.has(parent)) return fieldUnit(target.screen, key)
  if ((key === 'from' || key === 'to') && ranges.has(parent)) return 'cent'
  if (route === 'vermietung' && key === 'betrag') return 'cent'
  if (key === 'amount' && ['rente', 'kapital', 'vermietung', 'bescheid', 'verlauf'].includes(route)) return 'cent'
  if (route === 'bescheid' && key === 'assessment') return 'cent'
  if (key === 'eurJeChf' || key === 'chfJeEur') return undefined
  if (key.endsWith('Eur') || totals.has(key)) return 'cent'
  if (key.endsWith('Chf')) return 'rappen'
  return fieldUnit(target.screen, key)
}

function convert(value: unknown, unit: MoneyUnit, text: boolean, encode: boolean) {
  // An unreadable certificate line carries an empty draft until the user supplies a value.
  if (value == null || (text && value === '') || value === 'spaeter' || value === 'unklar') return value
  if (encode) {
    if (typeof value !== 'number' && typeof value !== 'string') throw new RangeError('Expected a monetary scalar')
    return toWireAmount(unit, value)
  }
  const major = readWireAmount(unit, value)
  if (text) return major
  const numeric = Number(major)
  if (minorAmount(numeric) !== minorAmount(major)) throw new RangeError('Amount exceeds domain precision')
  return numeric
}

function previousDisplay(value: unknown, unit: MoneyUnit, encode: boolean) {
  // Previous values on older cards may be display labels. Their write baseline is a separate raw field.
  if (typeof value === 'string') {
    if (['Ja', 'Nein', 'Nicht erfasst'].includes(value)) return value
    if (encode) {
      const suffix = unit === 'cent' ? ' €' : ' CHF'
      if (value.endsWith(suffix)) return convert(value.slice(0, -suffix.length), unit, true, true)
    }
  }
  return convert(value, unit, true, encode)
}

function nestedMask(value: unknown, route: string) {
  if (!value || typeof value !== 'object' || 'cent' in value || 'rappen' in value) return false
  return route === 'verlauf' || 'kind' in value || 'status' in value
}

function transform(data: unknown, ctx: Context, encode: boolean): unknown {
  if (ctx.depth > 32) throw new RangeError('Invalid tax document nesting')
  if (Array.isArray(data)) return data.map(item => transform(item, { ...ctx, depth: ctx.depth + 1 }, encode))
  if (!data || typeof data !== 'object') return data
  const obj = data as Dict
  const target = targetOf(obj, ctx)
  const { route, parent } = ctx
  return Object.fromEntries(Object.entries(obj).map(([key, value]) => {
    // Already integer units. Never scale a second time.
    if (key === 'wageColumns' || key === 'originalAmount') return [key, value]
    const unit = unitFor(key, { ...ctx, target })
    if ((key === 'amountsEur' || (parent === 'notices' && key === 'amounts')) && Array.isArray(value)) return [key, value.map(item => convert(item, 'cent', false, encode))]
    // History groups named prepayments, werbungskosten or delta contain figures of their own.
    const nested = nestedMask(value, route)
    if (unit && !nested) {
      const text = parent === 'answers' || companion.has(parent) || (route === 'kinder' && key.endsWith('Eur')) || textAmounts.has(key) || (target.text && draftFields.has(key))
      if (text && key === 'previousValue') return [key, previousDisplay(value, unit, encode)]
      return [key, convert(value, unit, text, encode)]
    }
    const screen = key === 'chLohnausweis' || key === 'chLetter' ? 'chLohnausweis' : key === 'lstb' ? 'lstb' : target.screen
    // PUT /{feld} returns the whole mask. Its non-monetary siblings must not inherit the input field.
    const next = nested && (unit || route === 'rente' || route === 'vermietung') ? { screen, field: key, text: false } : { ...target, screen }
    const percent = ctx.percent === true || nonMoneyFigures.has(key) || (parent === 'split' && key === 'parts')
    return [key, transform(value, { parent: key, route, target: next, depth: ctx.depth + 1, percent }, encode)]
  }))
}

function payload(url: string, data: unknown, encode: boolean) {
  const path = pathOf(url)
  const route = path[0] ?? ''
  const target = { screen: masks.get(route) ?? '', field: path.at(-1) ?? '', text: false }
  return transform(data, { route, parent: '', target, depth: 0 }, encode)
}

export const taxWire = {
  header: 'x-tax-money',
  version: 'minor-v1',
  report(route: 'verlauf' | 'vorschau', data: unknown) {
    return transform(data, { route, parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, true)
  },
  advisorMeta(data: unknown, encode: boolean) {
    return transform(data, { route: 'advisor', parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, encode)
  },
  requestUrl(url: string): string {
    if (pathOf(url)[0] !== 'veranlagungsartenvergleich') return url
    const params = new URLSearchParams(url.split('?')[1] ?? '')
    if (!params.has('zveB')) return url
    if (params.getAll('zveB').length !== 1 || params.has('zveBCent')) throw new RangeError('Ambiguous income')
    const cent = minorAmount(params.get('zveB')!)
    if (cent < 0 || cent % 100 !== 0) throw new RangeError('Expected whole euros')
    params.delete('zveB')
    params.set('zveBCent', String(cent))
    return url.split('?')[0] + '?' + params.toString()
  },
  applies(url: string): boolean {
    const route = pathOf(url)[0] ?? ''
    return masks.has(route) || reports.has(route) || route === 'parse' || route === 'verlauf'
  },
  encode: (url: string, data: unknown) => payload(url, data, true),
  decode: (url: string, data: unknown) => payload(url, data, false),
}
