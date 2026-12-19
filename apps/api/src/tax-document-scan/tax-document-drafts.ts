import { taxDocumentValue } from '../common/tax-document-value.js'
import { type Cents, formatEuroCents, euroFromCents, fieldLabel, majorText, receiptFilingYear, type OwlSourceId, type Screen } from '@steuereule/core'
import type { DocumentDraftField, DocumentStaging } from '../receipt/document-staging.port.js'
import type { ParseReceiptDto, ParseReceiptResponseDto, ParsedTaxDocumentResponseDto } from '../receipt/dto/parse-receipt.dto.js'
import { DETERMINISTIC_ENGINE, NOTHING_STAGED, SCAN_CHECK_NOTE, isFromOcr, noTaxYearReason, stagedDraftsOf, yearConflictOf } from '../receipt/parse/document-parse-steps.js'

/** What a deterministic reader of a German tax document found: the fields of one mask, in its order. */
export interface TaxDocumentRead {
  readonly kind: ParsedTaxDocumentResponseDto['kind']
  readonly taxYear: number | null
  /** Every field the mask could take from this document, in order; those read carry a value. */
  readonly review?: readonly { field: string; amount: Cents }[]
  readonly fields: readonly { readonly field: string; readonly value: number | string | undefined }[]
}

/** Where the drafts go and how the owl says what it read. */
export interface TaxDocumentTarget {
  readonly screen: Screen
  readonly sourceId: OwlSourceId
  readonly title: string
  /** A's or B's record; null when it is unclear whose document it is (nothing is staged then). */
  readonly person: 'A' | 'B' | null
  readonly dataUser: string | null
}

/**
 * The shared tail of the three readers (ADR-0097 §4/§5): the year rule, one draft per field read for the
 * year the document is for (Zero-Write), a scan's figures to be checked (ADR-0060), what was not read named.
 */
export async function stageTaxDocument(staging: DocumentStaging, userId: string, dto: ParseReceiptDto, read: TaxDocumentRead, target: TaxDocumentTarget): Promise<ParseReceiptResponseDto> {
  const filingYear = receiptFilingYear(read.taxYear, dto.taxYear)
  const fromScan = isFromOcr(dto)
  const status = fromScan ? ('pruefen' as const) : ('ok' as const)
  const found = read.fields.filter((f): f is { field: string; value: number | string } => f.value !== undefined)
  const fields: DocumentDraftField[] = found.map((f) => {
    const value = taxDocumentValue(target.screen, f.field, f.value)
    return { field: f.field, label: fieldLabel(target.screen, f.field) ?? f.field, value: typeof value === 'string' ? value : majorText(value.cent), status, reason: null }
  })
  const notes = (read.review ?? []).map(({ field, amount }) =>
    (fieldLabel(target.screen, field) ?? field) + ' mit ' + formatEuroCents(euroFromCents(amount)) + ' bitte am Original prüfen. Die Maske erwartet volle Euro.')
  const year = filingYear ?? dto.taxYear
  const staged =
    (dto.stageDraft ?? true) && filingYear !== null && target.person !== null && target.dataUser !== null && fields.length > 0
      ? stagedDraftsOf(
          await staging.stageDocumentDrafts(userId, filingYear, {
            screen: target.screen,
            person: target.person,
            digestUserId: target.dataUser,
            receiptId: dto.receiptId ?? null,
            engine: DETERMINISTIC_ENGINE,
            summaryText: [`Ich habe ${target.title}${target.person === 'B' ? ' von Person B' : ''} für ${year} gelesen.`, ...notes, ...(fromScan ? [SCAN_CHECK_NOTE] : [])].join('\n'),
            sourceId: target.sourceId,
            fields,
          }),
        )
      : NOTHING_STAGED
  const hint = await bankListHint(staging, userId, dto, target, filingYear, staged)
  return {
    mode: 'deterministic_fallback',
    securityBlocked: false,
    parsed: preview(target, read.taxYear ?? dto.taxYear, found[0], notes, hint),
    stagedAction: staged.stagedAction,
    assistantMessage: staged.assistantMessage,
    taxDocument: {
      kind: read.kind,
      receiptId: dto.receiptId ?? null,
      taxYearOnDocument: read.taxYear,
      yearConflict: yearConflictOf(read.taxYear, dto.taxYear),
      read: found.map((f) => f.field),
      notRead: read.fields.filter((f) => f.value === undefined).map((f) => f.field),
      stagedActionIds: staged.stagedActionIds,
    },
    draftsTaxYear: staged.stagedActionIds.length > 0 ? filingYear : null,
    noValuesReason: hint ? 'bankliste' : noTaxYearReason(dto, filingYear) ?? (found.length === 0 ? 'nichts_erkannt' : null),
  }
}

async function bankListHint(staging: DocumentStaging, userId: string, dto: ParseReceiptDto, target: TaxDocumentTarget, year: number | null, staged: typeof NOTHING_STAGED) {
  if (staged.noValuesReason === 'bankliste') return staged.assistantMessage?.content
  if (dto.stageDraft === false && target.screen === 'kapital' && year !== null) return staging.bankListHint?.(userId, year)
  return null
}

function preview(target: TaxDocumentTarget, taxYear: number, found: { field: string; value: string | number } | undefined, notes: string[], hint?: string | null): ParseReceiptResponseDto['parsed'] {
  const first = hint ? undefined : found
  const suggestion = first ? taxDocumentValue(target.screen, first.field, first.value) : null
  return {
    vendorCategory: 'sonstiges',
    receiptDate: null,
    amountEur: null,
    suggestedScreen: hint ? null : target.screen,
    suggestedField: first?.field ?? null,
    suggestedValue: typeof suggestion === 'string' ? suggestion : suggestion?.cent ?? null,
    summary: hint ?? [`${target.title.charAt(0).toUpperCase()}${target.title.slice(1)} gelesen.`, ...notes].join(' '),
    taxYear,
  }
}
