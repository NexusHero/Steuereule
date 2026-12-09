import { Inject, Injectable } from '@nestjs/common'
import { ASSESSMENT_POSITION_IDS, ISO_DATE_PATTERN, isValidAssessmentPositionAmount } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { UnprocessableError } from '../common/domain-error.js'
import { noticeRetrievalEnabled } from '../config/notice-retrieval.js'
import { ConfirmationService } from '../confirmation/confirmation.service.js'
import { PROFILE_REPOSITORY, type ProfileRepository } from '../profile/profile.repository.js'
import { NOTICE_SOURCE, type NoticeSource, type RetrievedNotice } from './notice-source.js'
import { noticeRetrievalUnavailable } from './unavailable-notice-source.js'

export type NoticeRetrievalResult =
  /** The tax administration has no Bescheid of the year to hand out yet. */
  | { readonly status: 'nicht-vorhanden' }
  | {
      readonly status: 'abgeholt'
      /** Fields of the Bescheid that were open and now hold the retrieved value, unconfirmed, with the origin finanzamt. */
      readonly filled: readonly string[]
      /** Fields that kept their value and got the retrieved one as a proposal beside it. */
      readonly proposed: readonly string[]
    }

/**
 * The electronic retrieval of the Steuerbescheid (ADR-0128): on the user's request the Bescheid of a year is
 * fetched and written into the Bescheid the app already keeps, so the Abgleich (ADR-0098 §8) runs on it as on
 * a typed or scanned one. The values go through the confirmation path as the origin `finanzamt`, like the
 * reports of the Belegabruf: the user wins (ADR-0111), an entered value stays and the retrieved one is
 * offered beside it.
 */
@Injectable()
export class NoticeRetrievalService {
  constructor(
    @Inject(NOTICE_SOURCE) private readonly source: NoticeSource,
    @Inject(PROFILE_REPOSITORY) private readonly profiles: Pick<ProfileRepository, 'findByUserId'>,
    @Inject(ConfirmationService) private readonly confirmation: Pick<ConfirmationService, 'write'>,
    @Inject(AuditService) private readonly audit: Pick<AuditService, 'append'>,
  ) {}

  /** Offered only with the switch on and a source that is there. */
  get available(): boolean {
    return noticeRetrievalEnabled() && this.source.available
  }

  async retrieve(userId: string, taxYear: number): Promise<NoticeRetrievalResult> {
    if (!this.available) throw noticeRetrievalUnavailable()
    const taxId = (await this.profiles.findByUserId(userId))?.steuerId?.trim()
    if (!taxId) throw new UnprocessableError('TAX_ID_MISSING', 'Für den Abruf des Bescheids fehlt die Steuer-ID.')

    const notice = await this.source.retrieve(taxId, taxYear)
    if (notice === null) return { status: 'nicht-vorhanden' }

    const filled: string[] = []
    const proposed: string[] = []
    for (const [field, value] of fieldsOf(notice)) {
      const result = await this.confirmation.write(userId, taxYear, `assessment.${field}`, value, { kind: 'finanzamt', reportId: `bescheid-${taxYear}` })
      if (result === 'geschrieben') filled.push(field)
      if (result === 'vorschlag') proposed.push(field)
    }
    await this.audit.append({ userId, action: 'WRITE', resource: 'bescheid-abholung' })
    return { status: 'abgeholt', filled, proposed }
  }
}

/** What of a retrieved notice the Bescheid can hold. An amount that is not whole euros or out of range is left out, not rounded. */
function fieldsOf(notice: RetrievedNotice): [string, string][] {
  const fields: [string, string][] = []
  for (const position of ASSESSMENT_POSITION_IDS) {
    const amount = notice.amounts[position]
    if (amount !== undefined && isValidAssessmentPositionAmount(position, amount)) fields.push([position, String(amount)])
  }
  if (notice.assessmentDate !== null && ISO_DATE_PATTERN.test(notice.assessmentDate)) fields.push(['assessmentDate', notice.assessmentDate])
  const explanations = notice.explanations?.trim()
  if (explanations) fields.push(['erlaeuterungen', explanations])
  return fields
}
