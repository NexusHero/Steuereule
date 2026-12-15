import type { MoneyUnit } from '../common/cents'
import { fieldSpec } from './field-catalog'
import { QUESTIONS } from './interview'
import type { EntryStepId } from '../domains/answers'

/** One unit for each monetary field across storage, HTTP and MCP. A currency suffix alone proves nothing. */
export function fieldUnit(screen: string, field: string): MoneyUnit | undefined {
  const spec = fieldSpec(screen, field)
  if (!spec) return undefined
  const kind = spec.value
  if (kind.kind === 'interview') {
    const form = QUESTIONS[spec.field as EntryStepId].form
    return form.kind === 'integer' && form.money ? 'cent' : undefined
  }
  if (kind.kind === 'integer' && (screen === 'assessment' || field === 'depreciationStatement')) return 'cent'
  if (kind.kind === 'amount' || (kind.kind === 'decimal' && kind.money)) return screen === 'chLohnausweis' ? 'rappen' : 'cent'
  return undefined
}
