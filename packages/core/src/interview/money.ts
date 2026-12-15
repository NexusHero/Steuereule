import { fieldSpec } from './field-catalog'
import { QUESTIONS } from './interview'
import type { EntryStepId } from '../domains/answers'

export type MoneyUnit = 'cent' | 'rappen'

/** One unit for each monetary field across storage, HTTP and MCP. A currency suffix alone proves nothing. */
export function fieldUnit(screen: string, field: string): MoneyUnit | undefined {
  const spec = fieldSpec(screen, field)
  if (!spec) return undefined
  const kind = spec.value
  if (kind.kind === 'interview') {
    const form = QUESTIONS[spec.field as EntryStepId].form
    return form.kind === 'integer' && !['weg', 'tage', 'ch-nichtrueckkehrtage'].includes(spec.field) ? 'cent' : undefined
  }
  if (kind.kind === 'integer' && (screen === 'assessment' || field === 'depreciationStatement')) return 'cent'
  if (kind.kind === 'amount' || (kind.kind === 'decimal' && kind.money)) return screen === 'chLohnausweis' ? 'rappen' : 'cent'
  return undefined
}

/** Decimal text at the legacy and display boundaries only. Never round a wire or stored value. */
export function minorAmount(major: string | number): number {
  const text = String(major)
  if (text.length > 32 || !/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw new RangeError('Expected an exact monetary amount')
  const [whole, fraction = ''] = text.split('.')
  const units = Number(whole + fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(units)) throw new RangeError('Unsafe monetary amount')
  return units + 0
}

export function majorText(units: number): string {
  if (!Number.isSafeInteger(units)) throw new RangeError('Expected whole cent or rappen')
  const digits = String(Math.abs(units)).padStart(3, '0')
  const fraction = digits.slice(-2).replace(/0{1,2}$/, '')
  return (units < 0 ? '-' : '') + digits.slice(0, -2) + (fraction ? '.' + fraction : '')
}

export type WireMoney = { cent: number } | { rappen: number }

export function toWireAmount(unit: MoneyUnit, major: string | number): WireMoney {
  const count = minorAmount(major)
  return unit === 'cent' ? { cent: count } : { rappen: count }
}

export function readWireAmount(unit: MoneyUnit, amount: unknown): string {
  if (!amount || typeof amount !== 'object' || Object.keys(amount).length !== 1 || !Object.hasOwn(amount, unit)) throw new RangeError('Wrong monetary unit')
  const count = (amount as Record<string, unknown>)[unit]
  if (typeof count !== 'number') throw new RangeError('Expected an integer')
  return majorText(count)
}
