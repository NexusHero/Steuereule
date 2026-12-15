import type { WageCell } from '@steuereule/core'

export interface WageColumn {
  grossCents: number
  wageTaxCents: number
  soliCents: number
  churchCents?: number
  spouseChurchCents?: number
}
export interface WageColumns {
  regularClass?: number
  regular: WageColumn
  additional: WageColumn
}

type Certificate = Partial<Record<'bruttoarbeitslohn' | 'lohnsteuer' | 'solidaritaetszuschlag' | 'kirchensteuer' | 'kirchensteuerEhegatte', string | WageCell>>
const cents = (value: string | WageCell | undefined) => {
  if (typeof value === 'number') return value
  if (!value || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

const valid = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 99_999_999_900
function validColumn(column: WageColumn) {
  return column && valid(column.grossCents) && valid(column.wageTaxCents) && column.wageTaxCents <= column.grossCents &&
    valid(column.soliCents) && valid(column.churchCents ?? 0) && valid(column.spouseChurchCents ?? 0)
}

function matchesOptional(total: number | null, left?: number, right?: number) {
  if (left == null && right == null) return total === null || total === 0
  return total !== null && (left ?? 0) + (right ?? 0) === total
}

/** A certificate may contain cents. The paper form truncates each gross box
 * independently. Legacy annual entries may be whole euros. An exact fractional entry must match to the cent. */
export function wageColumnIssue(columns: WageColumns, annual: Certificate): number | 'class' | 'columns' | null {
  const { regular: a, additional: b, regularClass } = columns
  if (!validColumn(a) || !validColumn(b) || b.grossCents === 0) return 'columns'
  if (regularClass != null && (!Number.isInteger(regularClass) || regularClass < 1 || regularClass > 5 || !a.grossCents)) return 'class'
  const gross = cents(annual.bruttoarbeitslohn)
  const total = a.grossCents + b.grossCents
  const printed = Math.floor(a.grossCents / 100) + Math.floor(b.grossCents / 100)
  if (gross !== total && (gross === null || ![printed, Math.floor(total / 100), Math.floor((total + 50) / 100)].includes(gross / 100))) return 3
  if (cents(annual.lohnsteuer) !== a.wageTaxCents + b.wageTaxCents) return 4
  const soli = annual.solidaritaetszuschlag == null ? 0 : cents(annual.solidaritaetszuschlag)
  if (soli !== a.soliCents + b.soliCents) return 5
  if (!matchesOptional(cents(annual.kirchensteuer), a.churchCents, b.churchCents)) return 6
  if (!matchesOptional(cents(annual.kirchensteuerEhegatte), a.spouseChurchCents, b.spouseChurchCents)) return 7
  return null
}

export function wageColumnsMatch(columns: WageColumns, annual: Certificate) {
  return wageColumnIssue(columns, annual) === null
}
