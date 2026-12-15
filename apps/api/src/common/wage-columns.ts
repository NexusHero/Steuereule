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

type Certificate = Partial<Record<'bruttoarbeitslohn' | 'lohnsteuer' | 'solidaritaetszuschlag' | 'kirchensteuer' | 'kirchensteuerEhegatte', string | null>>
const cents = (value: string | null | undefined) => {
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

/** Annual gross is captured once, rounded to the nearest euro. The printed gross has one whole-euro box per column. */
export function wageColumnsMatch(columns: WageColumns, annual: Certificate) {
  const { regular: a, additional: b, regularClass } = columns
  if (!validColumn(a) || !validColumn(b) || b.grossCents === 0) return false
  if (regularClass != null && (!Number.isInteger(regularClass) || regularClass < 1 || regularClass > 5 || !a.grossCents)) return false
  const gross = cents(annual.bruttoarbeitslohn)
  const soli = cents(annual.solidaritaetszuschlag)
  return gross === 100 * Math.floor((a.grossCents + b.grossCents + 50) / 100) &&
    cents(annual.lohnsteuer) === a.wageTaxCents + b.wageTaxCents &&
    soli === a.soliCents + b.soliCents &&
    matchesOptional(cents(annual.kirchensteuer), a.churchCents, b.churchCents) &&
    matchesOptional(cents(annual.kirchensteuerEhegatte), a.spouseChurchCents, b.spouseChurchCents)
}
