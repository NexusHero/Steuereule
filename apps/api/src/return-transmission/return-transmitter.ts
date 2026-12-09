import type { FilledReturn } from '../printout/filled-return.js'

export const RETURN_TRANSMITTER = Symbol('RETURN_TRANSMITTER')

/** One message of the official check, in the tax administration's own words. */
export interface TransmissionMessage {
  readonly severity: 'fehler' | 'hinweis'
  readonly text: string
  /** The field id of the filled return the message is about, where the adapter can trace it back; null otherwise. */
  readonly fieldId: string | null
}

export type ValidationOutcome =
  | { readonly status: 'ok'; readonly hints: readonly TransmissionMessage[] }
  | { readonly status: 'abgelehnt'; readonly messages: readonly TransmissionMessage[] }

export type PreviewOutcome =
  | { readonly status: 'ok'; readonly pdf: Uint8Array }
  | { readonly status: 'abgelehnt'; readonly messages: readonly TransmissionMessage[] }

export type SendOutcome =
  | { readonly status: 'gesendet'; readonly transferTicket: string; readonly protocolPdf: Uint8Array }
  /** The official check refused the return: nothing was sent. */
  | { readonly status: 'abgelehnt'; readonly messages: readonly TransmissionMessage[] }
  /** Certain that nothing reached the tax administration (e.g. ELSTER could not be reached): a new attempt may start. */
  | { readonly status: 'nicht-gesendet'; readonly reason: string }

/** What a send asks of the tax administration beyond filing the return. */
export interface SendOptions {
  /**
   * Asks for the data of the Bescheid to be handed out electronically later (ADR-0128). Whether the
   * retrieval depends on this request is an open fact of ADR-0128; the port carries it so the first sent
   * return is not the one that cannot be retrieved.
   */
  readonly requestNoticeData: boolean
}

/**
 * Transmits a filled return to the tax administration (ADR-0127). This module owns the port; the adapter is
 * the ERiC library of the tax administration once the operator has its package and certificate, and until
 * then one that says it is not there (`UnavailableReturnTransmitter`). The adapter sends as the operator
 * (the operator's certificate, ADR-0127 §5): the port takes no credential of the user.
 *
 * `send` must tell "certainly not sent" (an outcome) from "unknown" (a thrown error): after a throw the
 * service keeps the year claimed, so no second return follows a first one that may have arrived. An adapter
 * that can ask the tax administration afterwards settles such a year through the service (`settle`).
 */
export interface ReturnTransmitter {
  /** False: nothing can be checked or sent, and the app shows nothing of the electronic way. */
  readonly available: boolean
  /** True while the adapter can only send test cases the tax administration discards (no Hersteller-ID yet). */
  readonly testOnly: boolean
  /** The official plausibility check. Nothing is sent. */
  validate(filled: FilledReturn): Promise<ValidationOutcome>
  /** The return as the tax administration would receive it, as a PDF. Nothing is sent. */
  preview(filled: FilledReturn): Promise<PreviewOutcome>
  /** Checks and sends. On success the transfer ticket and the transmission protocol. */
  send(filled: FilledReturn, options: SendOptions): Promise<SendOutcome>
}
