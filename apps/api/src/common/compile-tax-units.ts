import type { OpenAPIObject } from '@nestjs/swagger'
import { taxWire } from '@steuereule/core'

// Compile once from Swagger for both the browser and the server. No OpenAPI document ships to the browser.
type Schema = {
  $ref?: string
  type?: string
  'x-money-unit'?: string
  'x-money-legacy-text'?: boolean
  properties?: Record<string, Schema>
  additionalProperties?: Schema
  items?: Schema
  allOf?: Schema[]
  anyOf?: Schema[]
  oneOf?: Schema[]
}
type Body = { content?: Record<string, { schema?: Schema }> }
type Operation = { requestBody?: Body; responses?: Record<string, Body> }
class Fields extends Map<string, string> {
  constructor(readonly requireIntegers = false) { super() }
}

function checkIntegerSchema(key: string, marker: string, schema: Schema) {
  if (marker === 'euroOrText' && (!schema.oneOf?.some(v => v.type === 'integer') || schema.oneOf.some(v => v.type === 'number'))) {
    throw new Error('Expected integer or text at ' + key)
  }
  const type = schema.type === 'array' ? schema.items?.type : schema.type
  if ((marker === 'payrollMap' || marker === 'centMap') && schema.additionalProperties?.type !== 'integer') {
    throw new Error('Expected integer ' + marker + ' in canonical DTO at ' + key)
  }
  // 'minor' also marks an entire object when its nested values already use their own contract.
  const amount = marker === 'cent' || marker === 'rappen' || marker === 'field' || (marker === 'minor' && type !== undefined && type !== 'object')
  if (amount && type !== 'integer') {
    throw new Error('Expected integer ' + marker + ' in canonical DTO at ' + key)
  }
}

function register(fields: Fields, key: string, schema: Schema) {
  const marker = schema['x-money-unit']
  if (!marker) return
  if (fields.requireIntegers) checkIntegerSchema(key, marker, schema)
  let unit = marker === 'context' ? 'cent' : marker
  if (schema.type === 'string' && !['byKey', 'catalog', 'display'].includes(marker)) {
    if (unit !== 'cent' && unit !== 'rappen') throw new Error('Missing monetary unit for text ' + key)
    unit = 'text_' + unit
  }
  const existing = fields.get(key)
  if (existing && existing !== unit) {
    throw new Error('Ambiguous monetary field ' + key)
  }
  fields.set(key, unit)
}

function visit(schema: Schema | undefined, definitions: Record<string, Schema>, fields: Fields, seen: Set<string>, parent = '') {
  if (!schema) return
  if (schema.$ref) {
    const identity = parent + '.' + schema.$ref
    if (seen.has(identity)) return
    seen.add(identity)
    visit(definitions[schema.$ref.split('/').at(-1)!], definitions, fields, seen, parent)
    return
  }
  for (const variant of [...schema.allOf ?? [], ...schema.anyOf ?? [], ...schema.oneOf ?? []]) visit(variant, definitions, fields, seen, parent)
  visit(schema.items, definitions, fields, seen, parent)
  for (const [key, property] of Object.entries(schema.properties ?? {})) {
    // Polymorphic cards can appear at the root, in chat messages or inside stored action arrays.
    const action = ['catalog', 'companions', 'display'].includes(property['x-money-unit'] ?? '')
    register(fields, parent && !action ? parent + '.' + key : key, property)
    // A percentage sub-tree can share RangeDto with money. Do not register its children as currency.
    if (!['percent', 'minor'].includes(property['x-money-unit'] ?? '')) visit(property, definitions, fields, seen, key)
  }
}

function collect(paths: Record<string, Record<string, Operation>>, definitions: Record<string, Schema>, canonical = false) {
  const routes = new Map<string, Fields>()
  for (const [template, methods] of Object.entries(paths)) {
    const path = taxWire.path(template.replace('{jahr}', '2025'))
    const route = path[0]
    const fields = (!canonical && route && routes.get(route)) || new Fields(canonical)
    const seen = new Set<string>()
    for (const op of Object.values(methods)) {
      for (const body of [op.requestBody, ...Object.values(op.responses ?? {})]) {
        visit(body?.content?.['application/json']?.schema, definitions, fields, seen)
      }
    }
    if (fields.size && !route) throw new Error('Unroutable monetary schema: ' + template)
    if (fields.size && route) routes.set(route, fields)
  }
  return routes
}

function projectLegacyAmount(field: Schema, unit: string | undefined) {
  if ((unit === 'payrollMap' || unit === 'centMap') && field.additionalProperties?.type === 'integer') {
    field.additionalProperties = { ...field.additionalProperties, type: 'number' }
  }
  if (unit === 'euroOrText' && field.oneOf) {
    field.oneOf = field.oneOf.map(v => v.type === 'integer' ? { ...v, type: 'number' } : v)
  }
  if (unit !== 'cent' && unit !== 'rappen' && unit !== 'field' && unit !== 'minor') return
  const numeric = field.type === 'array' ? field.items : field
  if (numeric?.type !== 'integer') return
  // Nest reuses the decorator's items object across app boots. Do not mutate it.
  if (field.type === 'array') field.items = { ...numeric, type: 'number' }
  else field.type = field['x-money-legacy-text'] ? 'string' : 'number'
  delete field['x-money-legacy-text']
}

/** Validate the actual Nest DTO schemas before publishing the installed v1 contract (ADR-0055). */
export function publishLegacyMoneySchema(document: OpenAPIObject): void {
  const definitions = document.components?.schemas as Record<string, Schema> | undefined
  if (!definitions) return
  collect(document.paths as Record<string, Record<string, Operation>>, definitions, true)
  // Installed clients share RangeDto with percentages. The canonical ranges below are monetary.
  const ranges = {
    WageTaxAllowanceDto: ['monthly', 'annual'],
    PreviewEstimateDto: ['result', 'incomeTax', 'taxableIncome'],
    YearEndLeverDto: ['saving'],
  }
  for (const [name, keys] of Object.entries(ranges)) {
    for (const key of keys) {
      const field = definitions[name]?.properties?.[key]
      const range = field?.allOf?.[0] ?? field
      if (range?.$ref === '#/components/schemas/EstimateMoneyRangeDto') range.$ref = '#/components/schemas/RangeDto'
    }
  }
  for (const dto of Object.values(definitions)) {
    if (!dto.properties) continue
    for (const [key, field] of Object.entries(dto.properties)) {
      const unit = field['x-money-unit']
      if ((unit === 'catalog' || unit === 'byKey') && field.oneOf) {
        delete field.oneOf
        dto.properties[key] = { type: 'string', ...field }
      }
      if (field === definitions.InterviewStateDto?.properties?.answers) field.additionalProperties = { type: 'string' }
      projectLegacyAmount(field, unit)
    }
  }
}

// Generated output must be identical across locales and ICU versions.
function byCodeUnit(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

export function renderTaxUnits(document: OpenAPIObject): string {
  const routes = collect(document.paths as Record<string, Record<string, Operation>>, document.components?.schemas as Record<string, Schema>)
  const rows = ['// Generated from DTO x-money-unit metadata by pnpm --filter @steuereule/api openapi:spec.',
    'export const taxUnits = {']
  for (const route of [...routes.keys()].sort(byCodeUnit)) {
    const fields = routes.get(route)!
    if (!fields.size) continue
    rows.push("  '" + route + "': {")
    for (const unit of [...new Set(fields.values())].sort(byCodeUnit)) {
      const keys = [...fields.keys()].filter(k => fields.get(k) === unit).sort(byCodeUnit).join(' ')
      rows.push('    ' + unit + ": '" + keys + "',")
    }
    rows.push('  },')
  }
  return [...rows, '} as const', ''].join('\n')
}
