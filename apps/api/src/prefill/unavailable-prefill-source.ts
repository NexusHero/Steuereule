import { UnavailableError } from '../common/domain-error.js'
import type { PrefillSource, RevocationResult } from './prefill-source.js'

const off = () => new UnavailableError('PREFILL_UNAVAILABLE', 'Der Abruf vom Finanzamt ist nicht eingerichtet.')

/** No ERiC procedure set up: nothing can be requested or retrieved, and the app shows nothing of it. */
export class UnavailablePrefillSource implements PrefillSource {
  readonly available = false

  request(): Promise<void> {
    return Promise.reject(off())
  }

  activate(): Promise<boolean> {
    return Promise.reject(off())
  }

  retrieve(): Promise<never[]> {
    return Promise.reject(off())
  }

  revoke(): Promise<RevocationResult> {
    return Promise.reject(off())
  }
}
