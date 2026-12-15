import { exactCentsFromText, majorText, ISO_DATE_PATTERN, PREPAYMENT_NOTICE_FIELDS } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'
import type { ScreenAccess } from '../common/screen-access.js'
import type { PrepaymentAmounts, PrepaymentNoticeRepository } from './prepayment-notice.repository.js'

export const PREPAYMENT_ACCESS_FIELDS = PREPAYMENT_NOTICE_FIELDS
const WHOLE_EUROS = /^\d+$/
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
        return value == null ? null : majorText(value)
      }
      return { noticeDate: r?.noticeDate ?? null, amount1: amount(0), amount2: amount(1), amount3: amount(2), amount4: amount(3) }
    },
    async write(userId, taxYear, _instance, field, value) {
      const current = (await notices.find(userId, taxYear)) ?? { userId, taxYear, noticeDate: null, amountsEur: [null, null, null, null] as PrepaymentAmounts }
      if (field === 'noticeDate') {
        if (value !== null && !ISO_DATE_PATTERN.test(value)) throw new InvalidInputError('FIELD_VALUE_INVALID', '"noticeDate" must be an ISO yyyy-mm-dd date.')
        await notices.save({ ...current, noticeDate: value })
        return true
      }
      const index = AMOUNT_INDEX[field]
      if (index === undefined) return false
      if (value !== null && (!WHOLE_EUROS.test(value.trim()) || value.trim().length > 9 || exactCentsFromText(value.trim()) > 10_000_000_000)) throw new InvalidInputError('FIELD_VALUE_INVALID', `"${field}" requires whole euros.`)
      const amounts = current.amountsEur.map((old, i) => (i === index ? (value === null ? null : exactCentsFromText(value.trim())) : old)) as unknown as PrepaymentAmounts
      await notices.save({ ...current, amountsEur: amounts })
      return true
    },
  }
}
