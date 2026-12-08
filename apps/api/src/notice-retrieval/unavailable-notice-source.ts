import { UnavailableError } from '../common/domain-error.js'
import type { NoticeSource } from './notice-source.js'

export const noticeRetrievalUnavailable = () => new UnavailableError('NOTICE_RETRIEVAL_UNAVAILABLE', 'Der Abruf des Bescheids vom Finanzamt ist nicht eingerichtet.')

/** No ERiC package set up: no Bescheid is retrieved, and none is made up (ADR-0128 §2). */
export class UnavailableNoticeSource implements NoticeSource {
  readonly available = false

  retrieve(): Promise<never> {
    return Promise.reject(noticeRetrievalUnavailable())
  }
}
