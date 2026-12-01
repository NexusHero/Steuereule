import { Injectable, type PipeTransform } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'
import { PENSION_FIELDS, type PensionFieldId } from '@steuereule/core'

@Injectable()
export class ParsePensionFieldPipe implements PipeTransform<unknown, PensionFieldId> {
  transform(value: unknown): PensionFieldId {
    if (typeof value !== 'string' || !(PENSION_FIELDS as readonly string[]).includes(value)) {
      throw new InvalidInputError('FIELD_UNKNOWN', `feld must be one of: ${PENSION_FIELDS.join(', ')}`)
    }
    return value as PensionFieldId
  }
}
