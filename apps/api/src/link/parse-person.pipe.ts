import { Injectable, type PipeTransform } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'

/** `?person=B` lets Person A record Person B's figures (ADR-0054); absent means the caller's own. */
@Injectable()
export class ParsePersonPipe implements PipeTransform<unknown, 'A' | 'B'> {
  transform(value: unknown): 'A' | 'B' {
    if (value === undefined || value === '' || value === 'A') return 'A'
    if (value === 'B') return 'B'
    throw new InvalidInputError('PERSON_INVALID', 'person must be A or B')
  }
}
