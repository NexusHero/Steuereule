import { fieldText, type ScreenAccess } from '../common/screen-access.js'
import { businessOfInstance } from '@steuereule/core'
import type { BusinessService } from './business.service.js'

export { businessOfInstance, instanceForBusiness } from '@steuereule/core'

export const BOOKING_FIELD_ACCESS = Symbol('BUCHUNG_FELDZUGRIFF')

/** The one field of a booking draft: the entry as JSON (core `serializeBookingDraft`). */
export const BOOKING_ACCESS_FIELDS = ['entry'] as const

/**
 * The confirmation path's view of a booking draft (ADR-0066 Zero-Write, ADR-0101 §18 and §22): the instance is
 * the draft's own reference. Reading gives the accepted draft while its entry stands; writing the draft
 * posts the journal entry, writing null (the draft's undo) posts its Storno — nothing is ever edited.
 */
export function bookingFieldAccess(service: Pick<BusinessService, 'acceptedDraft' | 'applyDraft'>): ScreenAccess {
  return {
    fields: BOOKING_ACCESS_FIELDS,
    withInstance: true,
    read: async (userId, taxYear, instance) => (instance === null ? null : { entry: await service.acceptedDraft(userId, taxYear, businessOfInstance(instance), instance) }),
    write: async (userId, taxYear, instance, field, input) => {
      const value = fieldText(input)
      if (instance === null || field !== 'entry') return false
      await service.applyDraft(userId, taxYear, businessOfInstance(instance), instance, value)
      return true
    },
  }
}
