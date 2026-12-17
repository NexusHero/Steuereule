import { assertAcquisitionDate } from './acquisition-date.js'
import { InvalidInputError } from '../common/domain-error.js'
import { RENTAL_FIELDS, type RentalFieldId } from '@steuereule/core'
import { fieldCents, fieldText, type ScreenAccess } from '../common/screen-access.js'
import type { RentalRepository } from './rental.repository.js'

/** What describes a rental object beyond its amounts (Anlage V Zeilen 1–13, 20, 33, 46, 86); the mask's address call stores them. */
const RENTAL_DETAIL_FIELDS = ['strasse', 'hausnummer', 'plz', 'city', 'livingArea', 'einheiten', 'depreciationAsLastYear', 'anschaffungsdatum', 'depreciationStatement', 'umlagen', 'schuldzinsen', 'anteilA'] as const
type RentalDetailField = (typeof RENTAL_DETAIL_FIELDS)[number]
export const RENTAL_ACCESS_FIELDS = [...RENTAL_FIELDS, ...RENTAL_DETAIL_FIELDS] as const

/** The confirmation path's view of the screen `vermietung` (ADR-0066): the instance is the rental object's id. */
export function rentalFieldAccess(rental: RentalRepository): ScreenAccess {
  return {
    fields: RENTAL_ACCESS_FIELDS,
    withInstance: true,
    async read(userId, taxYear, instance) {
      const property = (await rental.listForUserAndYear(userId, taxYear)).find((o) => o.id === instance)
      if (property === undefined) return null
      const details = Object.fromEntries(
        RENTAL_DETAIL_FIELDS.map((f) => {
          const v = property[f]
          return [f, typeof v === 'number' ? v : v == null ? null : String(v)]
        }),
      )
      return { ...Object.fromEntries(RENTAL_FIELDS.map((f) => [f, f === 'baujahr' ? property.baujahr : property[f] ?? null])), ...details }
    },
    async write(userId, taxYear, instance, field, value) {
      if (instance === null) return false
      if (field === 'anschaffungsdatum') assertAcquisitionDate(fieldText(value), taxYear)
      if (field === 'depreciationStatement' && value !== null && !(typeof value === 'number' ? value > 0 && value <= 99_999_999_900 && value % 100 === 0 : /^[1-9]\d{0,8}$/.test(value))) {
        throw new InvalidInputError('FIELD_VALUE_INVALID', 'Die AfA laut Aufstellung muss ein positiver Betrag in ganzen Euro sein.')
      }
      if ((RENTAL_DETAIL_FIELDS as readonly string[]).includes(field)) {
        const detail = field as RentalDetailField
        const stored = value === null ? null
          : detail === 'depreciationAsLastYear' ? value === 'true'
            : detail === 'depreciationStatement' || detail === 'umlagen' || detail === 'schuldzinsen' ? fieldCents(value) : fieldText(value)
        return (await rental.setAddress(userId, taxYear, instance, { [detail]: stored })) !== null
      }
      const key = field as RentalFieldId
      if (key === 'baujahr') return (await rental.setField(userId, taxYear, instance, key, fieldText(value))) !== null
      const cents = value === null || value === 'unklar' ? value : fieldCents(value)
      return (await rental.setField(userId, taxYear, instance, key, cents)) !== null
    },
  }
}
