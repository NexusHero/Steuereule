import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { OWN_FIRST_BUSINESS } from './business.repository.js'
import { euroFromCents, formatEur, checkBookingDraft, serializeBookingDraft } from '@steuereule/core'
import { bookingDraftFromReceipt, looksLikeEInvoice, readBusinessReceipt, readEInvoice } from '@steuereule/core/invoices'
import { DOCUMENT_STAGING, type DocumentStaging } from '../receipt/document-staging.port.js'
import { AuditService } from '../audit/audit.service.js'
import type { ParseReceiptDto, ParseReceiptResponseDto } from '../receipt/dto/parse-receipt.dto.js'
import { DocumentParseRegistry, type DocumentParseStrategy } from '../receipt/parse/document-parse.registry.js'
import { DETERMINISTIC_ENGINE } from '../receipt/parse/document-parse-steps.js'
import { BusinessService } from './business.service.js'

/**
 * `kind: 'geschaeftsbeleg'` (ADR-0101 §6, §18): a Rechnung or Quittung of the business through the one
 * receipt pipeline (ADR-0097). The core reads total, VAT rate, date and number and proposes the entry
 * (account, tax key, depreciation for an asset); the book checks it; it becomes a booking draft. Nothing
 * is booked until the user takes the draft (Zero-Write, ADR-0066).
 */
@Injectable()
export class BusinessReceiptParseStrategy implements DocumentParseStrategy, OnModuleInit {
  readonly kind = 'geschaeftsbeleg' as const

  constructor(
    @Inject(DocumentParseRegistry) private readonly registry: DocumentParseRegistry,
    @Inject(DOCUMENT_STAGING) private readonly staging: DocumentStaging,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(BusinessService) private readonly business: BusinessService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this)
  }

  async parse(userId: string, dto: ParseReceiptDto): Promise<ParseReceiptResponseDto> {
    const read = readBusinessReceipt(dto.rawText ?? '')
    const invoiceNotes = eInvoiceNotes(dto.rawText ?? '')
    await this.audit.append({ userId, action: 'READ', resource: 'beleg_analyse' })
    if (!(await this.business.pathOpen(userId, dto.taxYear))) return notSelfEmployed(read.date)

    const ref = dto.business !== undefined && dto.business > 1 ? { person: 'A' as const, business: dto.business } : OWN_FIRST_BUSINESS
    const target = await this.business.bookingTarget(userId, dto.taxYear, ref)
    const proposal = bookingDraftFromReceipt(read, {
      chart: target.chart,
      smallBusiness: target.smallBusiness,
      year: dto.taxYear,
      direction: dto.direction ?? 'ausgabe',
      receiptRef: dto.receiptId,
    })
    const nothing = nothingStaged(receiptSummary(read, proposal, invoiceNotes))
    if (!proposal.ok || dto.stageDraft === false) return nothing
    // The book checks the proposal before it becomes a draft.
    const check = checkBookingDraft(proposal.draft, target)
    if (!check.ok) return { ...nothing, parsed: { ...nothing.parsed, summary: check.reason } }

    const staged = await this.staging.stageBookingProposal(userId, dto.taxYear, {
      entry: serializeBookingDraft(proposal.draft),
      label: `Buchung: ${proposal.draft.text}`,
      reason: ['Aus dem Geschäftsbeleg gelesen.', ...invoiceNotes, ...proposal.notes].join(' '),
      summaryText: ['Ich habe den Geschäftsbeleg als Buchung vorbereitet. Prüf Konto, Steuersatz und Datum, bevor du sie übernimmst.', ...invoiceNotes, ...proposal.notes].join('\n'),
      receiptId: dto.receiptId ?? null,
      fromOcr: dto.textSource === 'ocr',
      business: ref.business,
      engine: DETERMINISTIC_ENGINE,
    })
    return { ...nothing, stagedAction: staged.action, assistantMessage: staged.assistantMessage, draftsTaxYear: dto.taxYear }
  }
}

type BusinessReceiptRead = ReturnType<typeof readBusinessReceipt>
type BookingProposal = ReturnType<typeof bookingDraftFromReceipt>

/** An E-Rechnung is read from its structure (ADR-0101 §22); a MINIMUM/BASIC-WL profile is said to be none. */
export function eInvoiceNotes(rawText: string): string[] {
  const invoice = looksLikeEInvoice(rawText) ? readEInvoice(rawText) : null
  if (!invoice?.ok) return []
  return [
    invoice.validEInvoice
      ? `E-Rechnung (${invoice.syntax === 'ubl' ? 'XRechnung UBL' : 'CII/ZUGFeRD'}) strukturiert gelesen${invoice.seller ? ` – ${invoice.seller}` : ''}.`
      : 'Die Datei ist ein ZUGFeRD-Profil MINIMUM oder BASIC-WL und damit keine E-Rechnung im Sinn des § 14 UStG; sie zählt als sonstige Rechnung.',
  ]
}

/** The receipt-level summary: the amount read and the proposed entry, or why there is none. */
export function receiptSummary(read: BusinessReceiptRead, proposal: BookingProposal, invoiceNotes: readonly string[]): ParseReceiptResponseDto['parsed'] {
  const amountEur = read.grossCents
  const originalAmount = read.grossRappen !== undefined ? { rappen: read.grossRappen } : amountEur !== null ? { cent: amountEur } : null
  return {
    vendorCategory: 'sonstiges',
    receiptDate: read.date,
    amountEur,
    ...(originalAmount && { originalAmount }),
    suggestedScreen: proposal.ok ? 'buchung' : null,
    suggestedField: proposal.ok ? 'entry' : null,
    suggestedValue: null,
    summary: proposal.ok ? [`Geschäftsbeleg${amountEur === null ? '' : ' über ' + formatEur(euroFromCents(amountEur))} gelesen.`, ...invoiceNotes].join(' ') : proposal.reason,
    taxYear: read.date ? Number(read.date.slice(0, 4)) : null,
  }
}

function nothingStaged(parsed: ParseReceiptResponseDto['parsed']): ParseReceiptResponseDto {
  return { mode: 'deterministic_fallback', securityBlocked: false, parsed, stagedAction: null, assistantMessage: null, draftsTaxYear: null }
}

/** Without self-employment there is no book to draft into. */
function notSelfEmployed(receiptDate: string | null): ParseReceiptResponseDto {
  const summary = 'Geschäftsbelege bucht SteuerEule nur für Selbstständige; dafür ist die Selbstständigkeit im Interview anzugeben.'
  return nothingStaged({ vendorCategory: 'sonstiges', receiptDate, amountEur: null, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary, taxYear: null })
}
