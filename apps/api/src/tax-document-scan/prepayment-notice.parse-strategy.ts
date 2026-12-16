import { paymentFields } from '../common/tax-document-value.js'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { parsePrepaymentNotice } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { DOCUMENT_STAGING, type DocumentStaging } from '../receipt/document-staging.port.js'
import type { ParseReceiptDto, ParseReceiptResponseDto } from '../receipt/dto/parse-receipt.dto.js'
import { DocumentParseRegistry, type DocumentParseStrategy } from '../receipt/parse/document-parse.registry.js'
import { stageTaxDocument } from './tax-document-drafts.js'

/**
 * `kind: 'vorauszahlungsbescheid'`: the Finanzamt's notice on income tax prepayments (§ 37 EStG, ADR-0119)
 * read by a fixed rule: its date and the income tax of each due date become drafts for the prepayment notice
 * of the year. The notice is the household's; the proposal to adjust it is computed from what the user takes.
 */
@Injectable()
export class PrepaymentNoticeParseStrategy implements DocumentParseStrategy, OnModuleInit {
  readonly kind = 'vorauszahlungsbescheid' as const

  constructor(
    @Inject(DocumentParseRegistry) private readonly registry: DocumentParseRegistry,
    @Inject(DOCUMENT_STAGING) private readonly staging: DocumentStaging,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this)
  }

  async parse(userId: string, dto: ParseReceiptDto): Promise<ParseReceiptResponseDto> {
    const read = parsePrepaymentNotice(dto.rawText ?? '')
    await this.auditService.append({ userId, action: 'READ', resource: 'beleg_analyse' })
    const { fields, review } = paymentFields(read.amountsCent)
    return stageTaxDocument(
      this.staging,
      userId,
      dto,
      { kind: this.kind, taxYear: read.taxYear, fields: [{ field: 'noticeDate', value: read.noticeDate ?? undefined }, ...fields], review },
      { screen: 'vorauszahlung', sourceId: 'estg-37', title: 'den Vorauszahlungsbescheid', person: 'A', dataUser: userId },
    )
  }
}
