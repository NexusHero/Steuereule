import { NotFoundError } from '../common/domain-error.js'
import type { NoticeSource } from './notice-source.js'

/** Not set up means not there (404), as for the Belegabruf: an off feature is not a server error. */
export const noticeRetrievalUnavailable = () => new NotFoundError('NOTICE_RETRIEVAL_UNAVAILABLE', 'Der Abruf des Bescheids vom Finanzamt ist nicht eingerichtet.')

/** No ERiC package set up: no Bescheid is retrieved, and none is made up (ADR-0128 §2). */
export class UnavailableNoticeSource implements NoticeSource {
  readonly available = false

  retrieve(): Promise<never> {
    return Promise.reject(noticeRetrievalUnavailable())
  }
}
