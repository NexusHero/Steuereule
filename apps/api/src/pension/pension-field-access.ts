import { PENSION_FIELDS } from '@steuereule/core'
import { fieldCents, fieldText, type ScreenAccess } from '../common/screen-access.js'
import type { PensionRepository } from './pension.repository.js'

export const PENSION_ACCESS_FIELDS = ['rentenart', ...PENSION_FIELDS] as const

/** The confirmation path's view of the screen `rente` (ADR-0066). */
export function pensionFieldAccess(pension: PensionRepository): ScreenAccess {
  return {
    fields: PENSION_ACCESS_FIELDS,
    withInstance: false,
    async read(userId, taxYear) {
      const r = await pension.findForUserAndYear(userId, taxYear)
      return {
        rentenart: r?.rentenart ?? null,
        jahresbetrag: r?.jahresbetrag ?? null,
        rentenbeginnJahr: r?.rentenbeginnJahr ?? null,
        rentenfreibetrag: r?.rentenfreibetrag ?? null,
        alterBeiRentenbeginn: r?.alterBeiRentenbeginn ?? null,
      }
    },
    async write(userId, taxYear, _instance, field, value) {
      if (field === 'rentenart') await pension.setPensionKind(userId, taxYear, fieldText(value))
      else if (field === 'jahresbetrag' || field === 'rentenfreibetrag') {
        await pension.setField(userId, taxYear, field, value === null || value === 'unklar' ? value : fieldCents(value))
      } else if (field === 'rentenbeginnJahr' || field === 'alterBeiRentenbeginn') {
        await pension.setField(userId, taxYear, field, fieldText(value))
      } else return false
      return true
    },
  }
}
