import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { CAPITAL_FIELDS, majorText, parseCapitalCertificate } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { DOCUMENT_STAGING, type DocumentStaging } from '../receipt/document-staging.port.js'
import type { ParseReceiptDto, ParseReceiptResponseDto } from '../receipt/dto/parse-receipt.dto.js'
import { DocumentParseRegistry, type DocumentParseStrategy } from '../receipt/parse/document-parse.registry.js'
import { stageTaxDocument } from './tax-document-drafts.js'

/**
 * `kind: 'kapitalbescheinigung'`: the bank's Steuerbescheinigung (§ 45a Abs. 2 EStG) read by a fixed rule
 * into drafts for the capital mask of the year it is for. The mask is the household's and says itself whose
 * depot it is, so the drafts go to the uploader's record and nobody is asked.
 */
@Injectable()
export class CapitalCertificateParseStrategy implements DocumentParseStrategy, OnModuleInit {
  readonly kind = 'kapitalbescheinigung' as const

  constructor(
    @Inject(DocumentParseRegistry) private readonly registry: DocumentParseRegistry,
    @Inject(DOCUMENT_STAGING) private readonly staging: DocumentStaging,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this)
  }

  async parse(userId: string, dto: ParseReceiptDto): Promise<ParseReceiptResponseDto> {
    const read = parseCapitalCertificate(dto.rawText ?? '')
    await this.auditService.append({ userId, action: 'READ', resource: 'beleg_analyse' })
    return stageTaxDocument(
      this.staging,
      userId,
      dto,
      { kind: this.kind, taxYear: read.taxYear, fields: CAPITAL_FIELDS.map((field) => ({ field, value: read.fields[field] === undefined ? undefined : majorText(read.fields[field]) })) },
      { screen: 'kapital', sourceId: 'estg-45a', title: 'die Steuerbescheinigung der Bank', person: 'A', dataUser: userId },
    )
  }
}
