import { taxWire, minorAmount, fieldSpec, fieldUnit, readWireAmount, toWireAmount, type WireMoney } from '@steuereule/core'

// The untrusted SDK input becomes a monetary value only after validation against the target field.
export type EntryValue = string | { cent: number } | { rappen: number }

export function unitInfo(screen: string, field: string) {
  const unit = fieldUnit(screen, field)
  if (!unit) return {}
  return { einheit: unit, schrittweite: fieldSpec(screen, field)?.value.kind === 'decimal' ? 1 : 100 }
}

export function outputValue(screen: string | null, field: string, value: string | number | null): string | WireMoney | null {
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

type ReportKind = 'verlauf' | 'vorschau' | 'report'

/** History and preview share HTTP's field units. Only MCP's presentation differs. */
export function reportAmounts(data: unknown, kind: ReportKind = 'report'): unknown {
  return present(kind === 'report' ? data : taxWire.report(kind, data))
}

function present(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(present)
  if (data === null || typeof data !== 'object') return data
  return Object.fromEntries(Object.entries(data).map(([name, value]: [string, unknown]) => {
    if (name === 'lesehilfe' && typeof value === 'string') return [name, value.replaceAll(/Eur\b/g, 'Cent').replaceAll(/Chf\b/g, 'Rappen')]
    if (value && typeof value === 'object' && Object.keys(value).length === 1) {
      if ('cent' in value && typeof value.cent === 'number') return [name.replace(/Eur$/, '') + 'Cent', value.cent]
      if ('rappen' in value && typeof value.rappen === 'number') return [name.replace(/Chf$/, '') + 'Rappen', value.rappen]
    }
    const key = name.replace(/Eur$/, 'Cent').replace(/Chf$/, 'Rappen')
    // MCP-only projections (e.g. splitting.advantageEur) use explicit unit suffixes.
    if (key !== name && typeof value === 'number') return [key, minorAmount(value)]
    return [key, present(value)]
  }))
}
