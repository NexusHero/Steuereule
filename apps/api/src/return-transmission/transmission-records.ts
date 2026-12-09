export const TRANSMISSION_RECORDS = Symbol('TRANSMISSION_RECORDS')

/** One electronic filing of a tax year: claimed before the send, completed with what the tax administration answered. */
export interface TransmissionRecord {
  readonly userId: string
  readonly taxYear: number
  /** `wird-gesendet`: a send started and its outcome is not recorded (running, or ended unknown). */
  readonly status: 'wird-gesendet' | 'gesendet'
  readonly transferTicket: string | null
  readonly protocolPdf: Uint8Array | null
  readonly sentAt: Date | null
}

/**
 * Where the transmissions are kept (ADR-0127 §4). This module owns the port. No adapter is bound yet: the
 * table is built with the ERiC adapter, when it is known what the protocol holds; until then the service
 * reports the way as not available.
 */
export interface TransmissionRecords {
  find(userId: string, taxYear: number): Promise<TransmissionRecord | null>
  /** Claims the year for one send, atomically; false when the year has a record already. */
  claim(userId: string, taxYear: number): Promise<boolean>
  /** Records the answer of the tax administration. The protocol is null only where a settled year has none left. */
  complete(userId: string, taxYear: number, sent: { readonly transferTicket: string; readonly protocolPdf: Uint8Array | null; readonly sentAt: Date }): Promise<void>
  /** Gives the claim back after a send that certainly did not happen. */
  release(userId: string, taxYear: number): Promise<void>
}
