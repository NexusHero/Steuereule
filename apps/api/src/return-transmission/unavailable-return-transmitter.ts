import { NotFoundError } from '../common/domain-error.js'
import type { PreviewOutcome, ReturnTransmitter, SendOutcome, ValidationOutcome } from './return-transmitter.js'

/**
 * Not set up means not there (404), as for the Belegabruf: the app offers nothing of it while it is off, and an
 * off feature is not a server error.
 */
export const transmissionUnavailable = () => new NotFoundError('TRANSMISSION_UNAVAILABLE', 'Die digitale Abgabe an ELSTER ist nicht eingerichtet.')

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
