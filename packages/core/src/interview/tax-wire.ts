import { DEPRECIATION_BASIS_FIELDS } from '../domains/rental'
import { payrollCountLines } from '../domains/business/payroll'
import { TAX_MASK_ROUTES, fieldSpec, validateFieldValue } from './field-catalog'
import { taxUnits } from './tax-units.generated'
import { decomposeProvenanceKey } from './marking'
import { fieldUnit } from './money'
import { majorText, minorAmount, readWireAmount, readWireMinor, toWireAmount, type MoneyUnit } from '../common/cents'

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
  if (/^\/v1\/belege(?:\/prueffelder\/\d{4}|\/upload|\/[^/]+\/zuordnung)?$/.test(clean)) return ['belege']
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

// Tool readings rename these three fields so the model can distinguish amounts
// from counts. They are additional to the fields in the history HTTP schema.
const splittingReading = new Set(['advantageEur', 'fromEur', 'toEur'])

function unitFor(key: string, context: Context, declared: string | undefined): MoneyUnit | undefined {
  const { parent, target } = context
  if (context.route === 'verlauf') {
    if (parent === 'splitting' && splittingReading.has(key)) return 'cent'
    // The advisor reading flattens the result and renames the waterfall.
    const group = parent === 'extraThousand' || parent === 'exchangeRate' ? 'result' : parent === 'reductions' ? 'waterfall' : undefined
    if (group && declarations.get('verlauf')?.get(group + '.' + key) === 'cent') return 'cent'
  }
  if (parent === 'answers') return fieldUnit('interview', key)
  if (context.dictionary) return fieldUnit(target.screen, key)
  if (declared === 'text_cent' || declared === 'cent') return 'cent'
  if (declared === 'text_rappen' || declared === 'rappen') return 'rappen'
  if (declared === 'catalog' || declared === 'byKey' || key === 'value' || (parent === 'undoSnapshot' && (key === 'previousValue' || key === 'appliedValue'))) return fieldUnit(target.screen, target.field)
  return fieldUnit(target.screen, key)
}

type Conversion = 'wrap' | 'unwrap' | 'fromTagged' | 'fromLegacy' | 'toTagged' | 'toLegacy'

function outputAmount(value: unknown, unit: MoneyUnit, text: boolean, tagged: boolean) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new RangeError('Expected an integer monetary amount')
  if (tagged) return { [unit]: value }
  const major = majorText(value)
  if (text) return major
  const numeric = Number(major)
  if (minorAmount(numeric) !== value) throw new RangeError('Amount exceeds legacy precision')
  return numeric
}

function convert(value: unknown, unit: MoneyUnit, text: boolean, mode: Conversion) {
  // An unreadable certificate line carries an empty draft until the user supplies a value.
  if (value == null || (text && value === '') || value === 'spaeter' || value === 'unklar') return value
  if (mode === 'fromTagged') return readWireMinor(unit, value)
  if (mode === 'toTagged' || mode === 'toLegacy') return outputAmount(value, unit, text, mode === 'toTagged')
  if (mode === 'fromLegacy' || mode === 'wrap') {
    if (typeof value !== 'number' && typeof value !== 'string') throw new RangeError('Expected a monetary scalar')
    if (mode === 'wrap') return toWireAmount(unit, value)
    if (typeof value !== (text ? 'string' : 'number')) throw new RangeError('Wrong legacy amount type')
    return minorAmount(value)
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
function returnAmounts(value: unknown, payroll: boolean, mode: Conversion) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('Expected tax return entries')
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, payroll && counts.has(k) ? v : convert(v, 'cent', false, mode)]))
}

type MarkerHandler = (value: unknown, mode: Conversion, target: Target) => unknown
const handlers = new Map<string, MarkerHandler>([
  ['centMap', (value, mode) => returnAmounts(value, false, mode)],
  ['payrollMap', (value, mode) => returnAmounts(value, true, mode)],
  ['euroOrText', (value, mode) => typeof value === 'string' ? value : convert(value, 'cent', false, mode)],
  ['minor', value => value],
  ['percent', value => value],
  // A pending card can have a formatted label. An applied card has the raw value
  // from its undo entry, even in older ad1 rows where this field was still text.
  ['display', (value, mode, target) => {
    const unit = fieldUnit(target.screen, target.field)
    if (!unit || value == null) return value
    if (typeof value === 'string') {
      if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) return value
      if (mode === 'unwrap') return value
      if (mode === 'fromTagged') return convert(value, unit, true, 'fromLegacy')
    }
    return convert(value, unit, true, mode)
  }],
])

/** Attach only the property path to failed input, never a submitted amount or other personal data. */
export class TaxMoneyFieldError extends RangeError {
  constructor(readonly field: string) {
    super('Invalid monetary value')
  }
}

function atField<T>(key: string, mode: Conversion, read: () => T): T {
  try {
    return read()
  } catch (error) {
    if (mode !== 'fromLegacy' && mode !== 'fromTagged' && mode !== 'unwrap') throw error
    const name = /^[a-zA-Z0-9_-]{1,100}$/.test(key) ? key : 'value'
    throw new TaxMoneyFieldError(error instanceof TaxMoneyFieldError ? name + '.' + error.field : name)
  }
}

// Old chat drafts may contain form input (for example "70.000 €"). Only the field
// catalogue can normalize that input. Never apply locale guesses to tagged integers.
function legacyDraftValue(target: Target, value: unknown): unknown {
  if (typeof value !== 'string' || /^-?\d+(?:\.\d{1,2})?$/.test(value)) return value
  const checked = validateFieldValue(target.screen, target.field, value)
  return checked.ok ? checked.value : value
}

/** This nested snapshot belongs to the cleared depreciation, not the field that
 * triggered the reset (which might be the year). Older ad1 rows kept text here. */
function clearedStatement(value: unknown, mode: Conversion): unknown {
  if (!value || typeof value !== 'object') return value
  const statement = value as Dict
  function amount(raw: unknown) {
    if (typeof raw === 'string' && (mode === 'unwrap' || mode === 'fromTagged')) {
      return mode === 'unwrap' ? raw : convert(raw, 'cent', true, 'fromLegacy')
    }
    return convert(raw, 'cent', true, mode)
  }
  const basis = statement.basis
  const previous = statement.previousMarking as Dict | null
  const proposal = previous?.proposal as Dict | null
  return {
    ...statement,
    previousValue: amount(statement.previousValue),
    ...(Array.isArray(basis) ? { basis: basis.map((item, index) => {
      const field = DEPRECIATION_BASIS_FIELDS[index]
      return field && fieldUnit('vermietung', field) === 'cent' ? amount(item) : item
    }) } : {}),
    ...(proposal ? { previousMarking: { ...previous, proposal: { ...proposal, value: amount(proposal.value) } } } : {}),
  }
}

// The installed asset response embeds this one mixed-unit record as a JSON string.
function assetResponse(route: string, key: string, value: unknown, mode: Conversion): unknown {
  if (route !== 'selbststaendig' || key !== 'specialDepreciation' || typeof value !== 'string') return value
  if (mode !== 'toTagged' && mode !== 'toLegacy' && mode !== 'unwrap') return value
  if (!value.trimStart().startsWith('{')) return value
  const record = JSON.parse(value) as Dict
  if (record.priorYearProfitEur == null) return value
  return JSON.stringify({ ...record, priorYearProfitEur: convert(record.priorYearProfitEur, 'cent', false, mode) })
}

function normalizeScalar(value: unknown, route:string, key:string, mode:Conversion, marker:string|undefined, unit:MoneyUnit, target: Target) {
  // Receipt projections supply v1 display text to the mobile client. Convert only on
  // the server's outbound path and only for catalog fields with a monetary unit.
  if (route === 'belege' && marker === 'catalog' && (mode === 'toTagged' || mode === 'toLegacy')) {
    return typeof value === 'string' ? convert(value, unit, true, 'fromLegacy') : value
  }
  return mode === 'fromLegacy' && route === 'advisor' && key === 'newValue' ? legacyDraftValue(target, value) : value
}

function transform(data: unknown, ctx: Context, mode: Conversion): unknown {
  if (ctx.depth > 32) throw new RangeError('Invalid tax document nesting')
  if (Array.isArray(data)) return data.map((item, index) => atField(String(index), mode, () => transform(item, { ...ctx, depth: ctx.depth + 1 }, mode)))
  if (!data || typeof data !== 'object') return assetResponse(ctx.route, ctx.parent, data, mode)
  const obj = data as Dict
  const target = targetOf(obj, ctx)
  const { route, parent } = ctx
  const definitions = declarations.get(route)
  return Object.fromEntries(Object.entries(obj).map(([key, value]) => atField(key, mode, () => {
    if (parent === 'undoSnapshot' && key === 'clearedStatement') return [key, clearedStatement(value, mode)]
    const marker = definitions?.get(parent ? parent + '.' + key : key) ?? (target.text ? definitions?.get(key) : undefined)
    const handle = marker && !(marker === 'display' && parent === 'undoSnapshot') && handlers.get(marker)
    if (handle) return [key, handle(value, mode, target)]
    const unit = unitFor(key, { ...ctx, target }, marker)
    const stringAmount = marker === 'byKey' || marker?.startsWith('text_') === true
    if (unit && marker && Array.isArray(value)) return [key, value.map((item, index) => atField(String(index), mode, () => convert(item, unit, stringAmount, mode)))]
    // History groups named prepayments, werbungskosten or delta contain figures of their own.
    const nested = nestedMask(value, target.screen)
    if (unit && !nested) {
      const text = parent === 'answers' || ctx.dictionary || stringAmount || (target.text && (marker === 'catalog' || key === 'value' || parent === 'undoSnapshot'))
      const raw = normalizeScalar(value, route, key, mode, marker, unit, target)
      return [key, convert(raw, unit, text, mode)]
    }
    const screen = target.screen
    // PUT /{feld} returns the whole mask. Its non-monetary siblings must not inherit the input field.
    const next = nested && fieldSpec(screen, key) ? { screen, field: key, text: false } : target
    return [key, transform(value, { parent: key, route, target: next, depth: ctx.depth + 1, dictionary: marker === 'companions' }, mode)]
  })))
}

function payload(url: string, data: unknown, mode: Conversion) {
  const path = pathOf(url)
  const route = path[0] ?? ''
  const target = { screen: TAX_MASK_ROUTES.get(route) ?? '', field: path.at(-1) ?? '', text: false }
  return transform(data, { route, parent: '', target, depth: 0 }, mode)
}

export const taxWire = {
  path: pathOf,
  header: 'x-tax-money',
  version: 'minor-v1',
  report(route: 'verlauf' | 'vorschau', data: unknown) {
    return transform(data, { route, parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, 'toTagged')
  },
  cockpitStatus(data: unknown) {
    return transform(data, { route: 'cockpit', parent: 'status', target: { screen: '', field: '', text: false }, depth: 0 }, 'toTagged')
  },
  readAdvisorMeta(data: unknown, tagged: boolean) {
    return transform(data, { route: 'advisor', parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, tagged ? 'fromTagged' : 'fromLegacy')
  },
  writeAdvisorMeta(data: unknown, tagged: boolean) {
    return transform(data, { route: 'advisor', parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, tagged ? 'toTagged' : 'toLegacy')
  },
  advisorMeta(data: unknown, encode: boolean) {
    return transform(data, { route: 'advisor', parent: '', target: { screen: '', field: '', text: false }, depth: 0 }, encode ? 'wrap' : 'unwrap')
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
  fromRequest: (url: string, data: unknown, tagged: boolean) => payload(url, data, tagged ? 'fromTagged' : 'fromLegacy'),
  toResponse: (url: string, data: unknown, tagged: boolean) => payload(url, data, tagged ? 'toTagged' : 'toLegacy'),
  encode: (url: string, data: unknown) => payload(url, data, 'wrap'),
  decode: (url: string, data: unknown) => payload(url, data, 'unwrap'),
}
