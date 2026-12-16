import { acceptsFieldCount, ISO_DATE_PATTERN, PREPAYMENT_NOTICE_FIELDS } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'
import { fieldCents, fieldText, type ScreenAccess } from '../common/screen-access.js'
import type { PrepaymentAmounts, PrepaymentNoticeRepository } from './prepayment-notice.repository.js'

export const PREPAYMENT_ACCESS_FIELDS = PREPAYMENT_NOTICE_FIELDS
const EURO_AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/
const AMOUNT_INDEX: Readonly<Record<string, number>> = { amount1: 0, amount2: 1, amount3: 2, amount4: 3 }

/**
 * The confirmation path's view of the screen `vorauszahlung` (ADR-0066, ADR-0119): the Vorauszahlungsbescheid
 * of a year, its date and the income tax of each due date, as a draft read from the notice sets them.
 */
export function prepaymentFieldAccess(notices: PrepaymentNoticeRepository): ScreenAccess {
  return {
    fields: PREPAYMENT_ACCESS_FIELDS,
    withInstance: false,
    async read(userId, taxYear) {
      const r = await notices.find(userId, taxYear)
      const amount = (i: number) => {
        const value = r?.amountsEur[i]
        return value ?? null
      }
      return { noticeDate: r?.noticeDate ?? null, amount1: amount(0), amount2: amount(1), amount3: amount(2), amount4: amount(3) }
    },
    async write(userId, taxYear, _instance, field, input) {
      const current = (await notices.find(userId, taxYear)) ?? { userId, taxYear, noticeDate: null, amountsEur: [null, null, null, null] as PrepaymentAmounts }
      if (field === 'noticeDate') {
        const value = fieldText(input)
        if (value !== null && !ISO_DATE_PATTERN.test(value)) throw new InvalidInputError('FIELD_VALUE_INVALID', '"noticeDate" must be an ISO yyyy-mm-dd date.')
        await notices.save({ ...current, noticeDate: value })
        return true
      }
      const index = AMOUNT_INDEX[field]
      if (index === undefined) return false
      const amount = typeof input === 'string' ? input.trim() : input
      const invalid = () => new InvalidInputError('FIELD_VALUE_INVALID', `"${field}" requires a non-negative euro amount with at most two decimal places.`)
      if (typeof amount === 'string' && !EURO_AMOUNT.test(amount)) throw invalid()
      const value = amount === null ? null : fieldCents(amount)
      if (value !== null && !acceptsFieldCount('vorauszahlung', field, value)) throw invalid()
      const amounts: [...PrepaymentAmounts] = [...current.amountsEur]
      amounts[index] = value
      await notices.save({ ...current, amountsEur: amounts })
      return true
    },
  }
}
