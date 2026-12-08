import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service.js'
import { ConflictError, NotFoundError, PaymentRequiredError, UnprocessableError } from '../common/domain-error.js'
import { returnTransmissionEnabled } from '../config/return-transmission.js'
import type { FilledReturn } from '../printout/filled-return.js'
import { PrintoutService } from '../printout/printout.service.js'
import { UnlockService } from '../unlock/unlock.service.js'
import { RETURN_TRANSMITTER, type ReturnTransmitter, type TransmissionMessage } from './return-transmitter.js'
import { TRANSMISSION_RECORDS, type TransmissionRecords } from './transmission-records.js'
import { transmissionUnavailable } from './unavailable-return-transmitter.js'

/** What the electronic way needs before it is offered; the names are for the operator, the app only reads `available`. */
export type TransmissionRequirement = 'ELSTER_EST_TRANSMISSION_ENABLED' | 'transmitter' | 'record-store'

export interface TransmissionAvailability {
  readonly available: boolean
  readonly testOnly: boolean
  readonly missing: readonly TransmissionRequirement[]
}

export interface TransmissionState {
  readonly available: boolean
  readonly testOnly: boolean
  /** The year's transmission, once it is sent. */
  readonly sent: { readonly sentAt: Date; readonly transferTicket: string } | null
}

/** The check before sending: first what the return itself still lacks, then what the official check says. */
export type TransmissionCheck =
  | { readonly status: 'unvollstaendig'; readonly missing: readonly string[]; readonly messages: readonly [] }
  | { readonly status: 'ok' | 'abgelehnt'; readonly missing: readonly []; readonly messages: readonly TransmissionMessage[] }

export type TransmissionResult =
  | { readonly status: 'gesendet'; readonly transferTicket: string; readonly sentAt: Date; readonly testOnly: boolean }
  | { readonly status: 'abgelehnt'; readonly messages: readonly TransmissionMessage[] }
  | { readonly status: 'nicht-gesendet'; readonly reason: string }

/**
 * The electronic filing of the income tax return (ADR-0127), the second way beside the paper printout. Both
 * read the same filled return (`PrintoutService.filledReturn`). The official check is free, as the printout's
 * check is; the preview and the send need the year's unlock, as the printed PDF does.
 */
@Injectable()
export class ReturnTransmissionService {
  constructor(
    @Inject(PrintoutService) private readonly printout: Pick<PrintoutService, 'filledReturn'>,
    @Inject(UnlockService) private readonly unlock: Pick<UnlockService, 'status'>,
    @Inject(AuditService) private readonly audit: Pick<AuditService, 'append'>,
    @Inject(RETURN_TRANSMITTER) private readonly transmitter: ReturnTransmitter,
    @Inject(TRANSMISSION_RECORDS) private readonly records: TransmissionRecords | null,
  ) {}

  availability(): TransmissionAvailability {
    const missing: TransmissionRequirement[] = [
      ...(returnTransmissionEnabled() ? [] : (['ELSTER_EST_TRANSMISSION_ENABLED'] as const)),
      ...(this.transmitter.available ? [] : (['transmitter'] as const)),
      ...(this.records ? [] : (['record-store'] as const)),
    ]
    const available = missing.length === 0
    return { available, testOnly: available && this.transmitter.testOnly, missing }
  }

  async state(userId: string, year: number): Promise<TransmissionState> {
    const { available, testOnly } = this.availability()
    if (!available) return { available, testOnly, sent: null }
    const record = await this.store().find(userId, year)
    const sent = record?.status === 'gesendet' && record.sentAt && record.transferTicket ? { sentAt: record.sentAt, transferTicket: record.transferTicket } : null
    return { available, testOnly, sent }
  }

  async check(userId: string, year: number): Promise<TransmissionCheck> {
    this.assertAvailable()
    const { filled, missing } = await this.printout.filledReturn(userId, year, 'uebermittlung-pruefung')
    if (missing.length > 0) return { status: 'unvollstaendig', missing, messages: [] }
    const outcome = await this.transmitter.validate(filled)
    return outcome.status === 'ok' ? { status: 'ok', missing: [], messages: outcome.hints } : { status: 'abgelehnt', missing: [], messages: outcome.messages }
  }

  /** The return as the tax administration would receive it. It shows the whole return, so it is paid like the printout. */
  async preview(userId: string, year: number): Promise<Uint8Array> {
    const filled = await this.paidAndComplete(userId, year, 'uebermittlung-vorschau')
    const outcome = await this.transmitter.preview(filled)
    if (outcome.status === 'abgelehnt') throw refused(outcome.messages)
    return outcome.pdf
  }

  /**
   * Sends the year once. The year is claimed before anything leaves: two requests cannot both send, and a send
   * whose outcome is unknown (the transmitter threw) keeps the claim, so no second return follows a first one
   * that may have arrived. A test-only transmitter leaves no record: the tax administration discards the case.
   */
  async send(userId: string, year: number): Promise<TransmissionResult> {
    const filled = await this.paidAndComplete(userId, year, 'uebermittlung')
    const records = this.store()
    const testOnly = this.transmitter.testOnly
    if (!(await records.claim(userId, year))) {
      const existing = await records.find(userId, year)
      if (existing?.status === 'gesendet') throw new ConflictError('RETURN_ALREADY_SENT', `Die Erklärung für ${year} ist schon übermittelt; eine Berichtigung sendet die App nicht.`)
      throw new ConflictError('TRANSMISSION_OUTCOME_OPEN', `Für ${year} läuft eine Übermittlung oder ihr Ausgang ist offen. Bitte sende nicht erneut.`)
    }
    // A throw leaves the claim in place on purpose: the outcome is unknown.
    const outcome = await this.transmitter.send(filled)
    if (outcome.status !== 'gesendet') {
      await records.release(userId, year)
      return outcome
    }
    const sentAt = new Date()
    if (testOnly) await records.release(userId, year)
    else await records.complete(userId, year, { transferTicket: outcome.transferTicket, protocolPdf: outcome.protocolPdf, sentAt })
    await this.audit.append({ userId, action: 'WRITE', resource: testOnly ? 'uebermittlung-test' : 'uebermittlung' })
    return { status: 'gesendet', transferTicket: outcome.transferTicket, sentAt, testOnly }
  }

  /** The transmission protocol of a sent year: the user's proof of filing. */
  async protocol(userId: string, year: number): Promise<Uint8Array> {
    this.assertAvailable()
    const record = await this.store().find(userId, year)
    if (record?.status !== 'gesendet' || !record.protocolPdf) throw new NotFoundError('TRANSMISSION_NOT_FOUND', `Für ${year} ist keine Erklärung übermittelt.`)
    await this.audit.append({ userId, action: 'READ', resource: 'uebermittlung-protokoll' })
    return record.protocolPdf
  }

  private async paidAndComplete(userId: string, year: number, auditResource: string): Promise<FilledReturn> {
    this.assertAvailable()
    if ((await this.unlock.status(userId, year)) !== 'freigeschaltet') {
      throw new PaymentRequiredError('TRANSMISSION_NOT_UNLOCKED', `Die digitale Abgabe für ${year} ist noch nicht freigeschaltet.`)
    }
    const { filled, missing } = await this.printout.filledReturn(userId, year, auditResource)
    if (missing.length > 0) throw new UnprocessableError('RETURN_INCOMPLETE', 'Für die Abgabe fehlen noch Angaben.', { missing })
    return filled
  }

  private assertAvailable(): void {
    if (!this.availability().available) throw transmissionUnavailable()
  }

  private store(): TransmissionRecords {
    if (!this.records) throw transmissionUnavailable()
    return this.records
  }
}

function refused(messages: readonly TransmissionMessage[]): UnprocessableError {
  return new UnprocessableError('RETURN_REFUSED', 'Die amtliche Prüfung hat die Erklärung abgelehnt.', { messages })
}
