import { isIsoDate } from '@steuereule/core'
import { InvalidInputError } from '../common/domain-error.js'

export function assertAcquisitionDate(date: string | null, taxYear: number): void {
  if (date === null) return
  if (!isIsoDate(date)) throw new InvalidInputError('FIELD_VALUE_INVALID', 'Das Anschaffungsdatum muss ein gültiges ISO-Datum sein (JJJJ-MM-TT).')
  if (Number(date.slice(0, 4)) > taxYear) throw new InvalidInputError('FIELD_VALUE_INVALID', 'Das Anschaffungsdatum muss spätestens im Steuerjahr liegen.')
}
