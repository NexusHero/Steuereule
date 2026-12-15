import { taxUnits } from './tax-units.generated'
import { decomposeProvenanceKey } from './marking'
import { fieldUnit } from './money'
import { minorAmount, readWireAmount, toWireAmount, type MoneyUnit } from '../common/cents'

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

/** Multiple is in cents, e.g. taxable income is entered in whole euros. */
const queryUnits = new Map<string, Record<string, number>>([
  ['veranlagungsartenvergleich', { zveB: 100 }],
  ['steuerklassenvergleich', { bruttoA: 1, bruttoB: 1 }],
])
export function moneyQuery(url: string) {
  return queryUnits.get(pathOf(url)[0] ?? '')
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

function unitFor(key: string, context: Context, declared: string | undefined): MoneyUnit | undefined {
  const { parent, target } = context
  if (context.percent) return undefined
  if (parent === 'answers') return fieldUnit('interview', key)
  if (companion.has(parent)) return fieldUnit(target.screen, key)
  if (declared === 'text_cent' || declared === 'cent') return 'cent'
  if (declared === 'text_rappen' || declared === 'rappen') return 'rappen'
  if (draftFields.has(key)) return fieldUnit(target.screen, target.field)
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
    const marker = declarations.get(route)?.get(parent ? parent + '.' + key : key)
    const unit = unitFor(key, { ...ctx, target }, marker)
    const stringAmount = marker?.startsWith('text_') === true
    if (unit && marker && Array.isArray(value)) return [key, value.map(item => convert(item, unit, stringAmount, encode))]
    // History groups named prepayments, werbungskosten or delta contain figures of their own.
    const nested = nestedMask(value, route)
    if (unit && !nested) {
      const text = parent === 'answers' || companion.has(parent) || stringAmount || (target.text && draftFields.has(key))
      if (text && key === 'previousValue') return [key, previousDisplay(value, unit, encode)]
      return [key, convert(value, unit, text, encode)]
    }
    const screen = key === 'chLohnausweis' || key === 'chLetter' ? 'chLohnausweis' : key === 'lstb' ? 'lstb' : target.screen
    // PUT /{feld} returns the whole mask. Its non-monetary siblings must not inherit the input field.
    const next = nested && (unit || route === 'rente' || route === 'vermietung') ? { screen, field: key, text: false } : { ...target, screen }
    const percent = ctx.percent === true || marker === 'percent'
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
    return masks.has(route) || reports.has(route) || route === 'parse' || route === 'verlauf' ? route : undefined
  },
  applies(url: string): boolean {
    return taxWire.route(url) !== undefined
  },
  encode: (url: string, data: unknown) => payload(url, data, true),
  decode: (url: string, data: unknown) => payload(url, data, false),
}
