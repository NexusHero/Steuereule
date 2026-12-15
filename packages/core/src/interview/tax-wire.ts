import { payrollCountLines } from '../domains/business/payroll'
import { TAX_MASK_ROUTES, fieldSpec } from './field-catalog'
import { taxUnits } from './tax-units.generated'
import { decomposeProvenanceKey } from './marking'
import { fieldUnit } from './money'
import { minorAmount, readWireAmount, toWireAmount, type MoneyUnit } from '../common/cents'

// The OpenAPI generator assigns a unit only to explicitly annotated fields. A polymorphic
// question, proposal or mask line takes its unit from the field catalog at runtime.
const declarations = new Map<string, Map<string, string>>()
for (const [route, groups] of Object.entries(taxUnits)) {
  const keys = new Map<string, string>()
  for (const [unit, words] of Object.entries(groups)) {
    for (const key of words.split(' ')) keys.set(key, unit)
  }
  declarations.set(route, keys)
}

type Dict = Record<string, unknown>
type Target = { screen: string; field: string; text: boolean }
type Context = { dictionary?: boolean; route: string; parent: string; target: Target; depth: number }

function pathOf(url: string) {
  const clean = url.split('?')[0]!
  if (/^\/v1\/belege\/[^/]+\/inhaber$/.test(clean)) return ['inhaber']
  if (clean === '/v1/belege/parse') return ['parse']
  if (clean === '/v1/verlauf') return ['verlauf']
  const match = /^\/v1\/steuerjahre\/\d{4}\/(.+)$/.exec(clean)
  return match?.[1]?.split('/') ?? []
}

/** Multiple is in cents, e.g. taxable income is entered in whole euros. */
const queryUnits = new Map<string, Record<string, number>>([
  ['veranlagungsartenvergleich', { zveB: 100 }],
  ['steuerklassenvergleich', { bruttoA: 1, bruttoB: 1 }],
])
export function moneyQuery(url: string) {
  return queryUnits.get(pathOf(url)[0] ?? '')
}

function targetOf(obj: Dict, context: Context): Target {
  const { target, parent } = context
  if (typeof obj.key === 'string' && (parent === 'undoSnapshot' || Object.keys(obj).some(k => declarations.get(context.route)?.get(parent + '.' + k) === 'byKey'))) {
    const { screen, field } = decomposeProvenanceKey(obj.key)
    return { screen, field, text: true }
  }
  if (typeof obj.screen === 'string' && typeof obj.field === 'string') return { screen: obj.screen, field: obj.field, text: true }
  if (typeof obj.suggestedScreen === 'string' && typeof obj.suggestedField === 'string') return { screen: obj.suggestedScreen, field: obj.suggestedField, text: true }
  if (target.screen === 'interview' && typeof obj.questionId === 'string') return { screen: 'interview', field: obj.questionId, text: true }
  if (parent === 'fields' || parent === 'positions') {
    const field = obj.id ?? obj.field
    if (typeof field === 'string') return { ...target, field }
  }
  return target
}

function unitFor(key: string, context: Context, declared: string | undefined): MoneyUnit | undefined {
  const { parent, target } = context
  if (parent === 'answers') return fieldUnit('interview', key)
  if (context.dictionary) return fieldUnit(target.screen, key)
  if (declared === 'text_cent' || declared === 'cent') return 'cent'
  if (declared === 'text_rappen' || declared === 'rappen') return 'rappen'
  if (declared === 'catalog' || declared === 'byKey' || key === 'value' || (parent === 'undoSnapshot' && (key === 'previousValue' || key === 'appliedValue'))) return fieldUnit(target.screen, target.field)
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

function nestedMask(value: unknown, screen: string) {
  if (!value || typeof value !== 'object' || 'cent' in value || 'rappen' in value) return false
  return !screen || 'kind' in value || 'status' in value
}

// A VAT return can use the same line numbers for amounts.
const counts = new Set<string>(Object.values(payrollCountLines))
function returnAmounts(value: unknown, payroll: boolean, encode: boolean) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('Expected tax return entries')
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, payroll && counts.has(k) ? v : convert(v, 'cent', false, encode)]))
}

type MarkerHandler = (value: unknown, encode: boolean, target: Target) => unknown
const handlers = new Map<string, MarkerHandler>([
  ['centMap', (value, encode) => returnAmounts(value, false, encode)],
  ['payrollMap', (value, encode) => returnAmounts(value, true, encode)],
  ['euroOrText', (value, encode) => typeof value === 'string' ? value : convert(value, 'cent', false, encode)],
  ['minor', value => value],
  ['percent', value => value],
  // Card labels are prose. Older tagged snapshots remain readable.
  ['display', (value, encode, target) => {
    const unit = fieldUnit(target.screen, target.field)
    return !encode && unit && typeof value === 'object' ? convert(value, unit, true, false) : value
  }],
])

function transform(data: unknown, ctx: Context, encode: boolean): unknown {
  if (ctx.depth > 32) throw new RangeError('Invalid tax document nesting')
  if (Array.isArray(data)) return data.map(item => transform(item, { ...ctx, depth: ctx.depth + 1 }, encode))
  if (!data || typeof data !== 'object') return data
  const obj = data as Dict
  const target = targetOf(obj, ctx)
  const { route, parent } = ctx
  const definitions = declarations.get(route)
  return Object.fromEntries(Object.entries(obj).map(([key, value]) => {
    const marker = definitions?.get(parent ? parent + '.' + key : key) ?? (target.text ? definitions?.get(key) : undefined)
    const handle = marker && !(marker === 'display' && parent === 'undoSnapshot') && handlers.get(marker)
    if (handle) return [key, handle(value, encode, target)]
    const unit = unitFor(key, { ...ctx, target }, marker)
    const stringAmount = marker === 'byKey' || marker?.startsWith('text_') === true
    if (unit && marker && Array.isArray(value)) return [key, value.map(item => convert(item, unit, stringAmount, encode))]
    // History groups named prepayments, werbungskosten or delta contain figures of their own.
    const nested = nestedMask(value, target.screen)
    if (unit && !nested) {
      const text = parent === 'answers' || ctx.dictionary || stringAmount || (target.text && (marker === 'catalog' || key === 'value' || parent === 'undoSnapshot'))
      return [key, convert(value, unit, text, encode)]
    }
    const screen = target.screen
    // PUT /{feld} returns the whole mask. Its non-monetary siblings must not inherit the input field.
    const next = nested && fieldSpec(screen, key) ? { screen, field: key, text: false } : target
    return [key, transform(value, { parent: key, route, target: next, depth: ctx.depth + 1, dictionary: marker === 'companions' }, encode)]
  }))
}

function payload(url: string, data: unknown, encode: boolean) {
  const path = pathOf(url)
  const route = path[0] ?? ''
  const target = { screen: TAX_MASK_ROUTES.get(route) ?? '', field: path.at(-1) ?? '', text: false }
  return transform(data, { route, parent: '', target, depth: 0 }, encode)
}

export const taxWire = {
  path: pathOf,
  header: 'x-tax-money',
  version: 'minor-v1',
  report(route: 'verlauf' | 'vorschau', data: unknown) {
    return transform(data, { route, parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, true)
  },
  advisorMeta(data: unknown, encode: boolean) {
    return transform(data, { route: 'advisor', parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, encode)
  },
  requestUrl(url: string): string {
    const units = moneyQuery(url)
    if (!units) return url
    const params = new URLSearchParams(url.split('?')[1] ?? '')
    let changed = false
    for (const [name, step] of Object.entries(units)) {
      if (!params.has(name)) continue
      if (params.getAll(name).length !== 1 || params.has(name + 'Cent')) throw new RangeError('Ambiguous income')
      const cent = minorAmount(params.get(name)!)
      if (cent < 0 || cent % step !== 0) throw new RangeError('Invalid income increment')
      params.delete(name)
      params.set(name + 'Cent', String(cent))
      changed = true
    }
    return changed ? url.split('?')[0] + '?' + params.toString() : url
  },
  route(url: string): string | undefined {
    const route = pathOf(url)[0] ?? ''
    return declarations.has(route) || TAX_MASK_ROUTES.has(route) ? route : undefined
  },
  applies(url: string): boolean {
    return taxWire.route(url) !== undefined
  },
  encode: (url: string, data: unknown) => payload(url, data, true),
  decode: (url: string, data: unknown) => payload(url, data, false),
}
