import { minorAmount, fieldSpec, fieldUnit, readWireAmount, toWireAmount, type WireMoney } from '@steuereule/core'

export type EntryValue = string | WireMoney

export function unitInfo(screen: string, field: string) {
  const unit = fieldUnit(screen, field)
  if (!unit) return {}
  return { einheit: unit, schrittweite: fieldSpec(screen, field)?.value.kind === 'decimal' ? 1 : 100 }
}

export function outputValue(screen: string | null, field: string, value: string | number | null): EntryValue | null {
  if (value === null || value === 'spaeter' || value === 'unklar') return value
  const unit = screen && fieldUnit(screen, field)
  return unit ? toWireAmount(unit, value) : String(value)
}

export function inputValue(screen: string, field: string, value: EntryValue): { ok: true; text: string } | { ok: false; error: string } {
  const { einheit, schrittweite } = unitInfo(screen, field.trim())
  if (!einheit || value === 'spaeter' || value === 'unklar') {
    return typeof value === 'string' ? { ok: true, text: value } : { ok: false, error: 'INVALID_VALUE: Dieses Feld erwartet Text.' }
  }
  try {
    const text = readWireAmount(einheit, value)
    // Reject before the legacy field normalizer could treat the dot as a thousands separator.
    if (schrittweite === 100 && text.includes('.')) return { ok: false, error: 'INVALID_VALUE: Dieses Feld braucht ein Vielfaches von 100 ' + einheit + '.' }
    return { ok: true, text }
  } catch {
    return { ok: false, error: 'INVALID_VALUE: Geld als Objekt mit ganzzahligem Feld „' + einheit + '“ übergeben.' }
  }
}

/** Report DTOs use currency-suffixed scalars and ranges. Rate tools and printed strings bypass this adapter. */
export function reportAmounts(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(reportAmounts)
  if (data === null || typeof data !== 'object') return data
  const record = data as Record<string, unknown>
  const range = typeof record.from === 'number' && typeof record.to === 'number'
  return Object.fromEntries(Object.entries(data).map(([name, value]) => {
    const key = range && (name === 'from' || name === 'to') ? name + 'Cent' : name.replace(/Eur$/, 'Cent').replace(/Chf$/, 'Rappen')
    if (name === 'lesehilfe' && typeof value === 'string') return [name, value.replaceAll(/Eur\b/g, 'Cent').replaceAll(/Chf\b/g, 'Rappen')]
    if (key !== name && typeof value === 'number') return [key, minorAmount(value)]
    return [key, reportAmounts(value)]
  }))
}
