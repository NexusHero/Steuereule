import { TAX_OFFICE_REPORT_KINDS, asCents, euroFromCents, minorAmount, type TaxOfficeReport } from '@steuereule/core'

// One marker inside encryption covers the entire German report. Dates, versions and years never scale.
const PREFIX = 'pf1:'

function mapAmounts<T extends number>(report: TaxOfficeReport<number>, convert: (n: number) => T): TaxOfficeReport<T> {
  const count = (n: number) => {
    if (typeof n !== 'number') throw new RangeError('Expected a numeric report amount')
    return convert(n)
  }
  switch (report.kind) {
    case 'lohnsteuerbescheinigung':
      return { ...report, amounts: Object.fromEntries(Object.entries(report.amounts).map(([field, n]) => [field, count(n)])) }
    case 'rentenbezugsmitteilung':
      return { ...report, annualAmount: count(report.annualAmount) }
    case 'kranken-pflegeversicherung':
      return { ...report, basicHealth: count(report.basicHealth), care: count(report.care) }
    case 'altersvorsorgevertrag':
    case 'basisrente':
      return { ...report, contribution: count(report.contribution) }
    default:
      throw new RangeError('Unknown tax office report')
  }
}

/** A report of a newer kind stays in storage until this client understands it. */
export function knownReport(content: string): TaxOfficeReport | null {
  const tagged = content.startsWith(PREFIX)
  const report: TaxOfficeReport<number> = JSON.parse(tagged ? content.slice(PREFIX.length) : content)
  if (!(TAX_OFFICE_REPORT_KINDS as readonly string[]).includes(report.kind)) return null
  return mapAmounts(report, tagged ? asCents : n => asCents(minorAmount(n)))
}

export function readReport(content: string): TaxOfficeReport {
  const report = knownReport(content)
  if (!report) throw new RangeError('Unknown tax office report')
  return report
}

export function storeReport(report: TaxOfficeReport, tagged: boolean): string {
  if (tagged) return PREFIX + JSON.stringify(mapAmounts(report, asCents))
  return JSON.stringify(mapAmounts(report, n => {
    const euros = euroFromCents(asCents(n))
    if (minorAmount(euros) !== n) throw new RangeError('Report cannot be represented in the legacy format')
    return euros
  }))
}
