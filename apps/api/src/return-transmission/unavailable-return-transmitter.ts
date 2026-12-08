import { UnavailableError } from '../common/domain-error.js'
import type { PreviewOutcome, ReturnTransmitter, SendOutcome, ValidationOutcome } from './return-transmitter.js'

export const transmissionUnavailable = () => new UnavailableError('TRANSMISSION_UNAVAILABLE', 'Die digitale Abgabe an ELSTER ist nicht eingerichtet.')

/** No ERiC package set up: nothing is checked, previewed or sent, and nothing pretends to be (ADR-0127 §3). */
export class UnavailableReturnTransmitter implements ReturnTransmitter {
  readonly available = false
  readonly testOnly = false

  validate(): Promise<ValidationOutcome> {
    return Promise.reject(transmissionUnavailable())
  }

  preview(): Promise<PreviewOutcome> {
    return Promise.reject(transmissionUnavailable())
  }

  send(): Promise<SendOutcome> {
    return Promise.reject(transmissionUnavailable())
  }
}
