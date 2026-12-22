import { InvalidInputError } from '../common/domain-error.js'
import { assertTravelDaysFit } from '../commute/ways-to-work.js'
import type { TaxCaseReader, TaxCaseRecords } from '../tax-case/tax-case.reader.js'
import type { EstimatePreviewDto } from './dto/estimate-preview.dto.js'

/** Copy the selected person's facts. Every other read (including the other spouse) stays real. */
export async function previewReader(cases: TaxCaseReader, owner: string, year: number, draft: EstimatePreviewDto): Promise<TaxCaseReader> {
  const invalid = () => new InvalidInputError('INVALID_PREVIEW', 'Bitte genau eine Angabe prüfen.')
  const { included, travelDays, secondWay, propertyId, annualRent } = draft
  if ([included, travelDays, annualRent].filter(value => value !== undefined).length !== 1) throw invalid()
  if (secondWay !== undefined && travelDays === undefined) throw invalid()
  if (propertyId !== undefined && annualRent === undefined) throw invalid()
  if (annualRent !== undefined) {
    if (!propertyId || draft.person !== 'A') throw invalid()
    const { rentals } = await cases.read(owner, year, ['rentals'])
    if (!rentals.some(r => r.id === propertyId)) throw new InvalidInputError('PREVIEW_UNAVAILABLE', 'Bitte das Mietobjekt prüfen.')
    return withOverride(cases, owner, year, {
      rentals: rentals.map(r => r.id === propertyId ? { ...r, mieteinnahmen: annualRent } : r),
    })
  }
  if (included !== undefined) {
    const { salaryStatement } = await cases.read(owner, year, ['salaryStatement'])
    if (!salaryStatement?.nGre.familienzulagenChf) throw invalid()
    const nGre = { ...salaryStatement.nGre, familienzulagenImBruttolohn: included }
    return withOverride(cases, owner, year, { salaryStatement: { ...salaryStatement, nGre } })
  }
  if (travelDays === undefined) throw invalid()
  const { commute } = await cases.read(owner, year, ['commute'])
  if (!commute) throw new InvalidInputError('PREVIEW_UNAVAILABLE', 'Bitte zuerst den Arbeitsweg erfassen.')
  if (secondWay && !commute.secondFrom) throw invalid()
  const changed = secondWay ? { ...commute, secondTravelDays: travelDays } : { ...commute, travelDays }
  assertTravelDaysFit(year, changed)
  return withOverride(cases, owner, year, { commute: changed })
}

function withOverride(cases: TaxCaseReader, owner: string, year: number, override: Partial<TaxCaseRecords>): TaxCaseReader {
  return {
    async read(id, taxYear, parts) {
      const current = await cases.read(id, taxYear, parts)
      if (id !== owner || taxYear !== year) return current
      const result = { ...current }
      for (const key of parts) {
        if (Object.hasOwn(override, key)) Object.assign(result, { [key]: override[key] })
      }
      return result
    },
  }
}
