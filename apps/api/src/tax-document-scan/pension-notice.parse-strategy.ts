import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { PENSION_FIELDS, certificateHolderPerson, parsePensionNotice, receiptFilingYear } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { holderWithoutPartner } from '../ch-certificate-scan/document-holder.js'
import { LinkService } from '../link/link.service.js'
import { DOCUMENT_STAGING, type DocumentStaging } from '../receipt/document-staging.port.js'
import type { ParseReceiptDto, ParseReceiptResponseDto } from '../receipt/dto/parse-receipt.dto.js'
import { DocumentParseRegistry, type DocumentParseStrategy } from '../receipt/parse/document-parse.registry.js'
import { stageTaxDocument } from './tax-document-drafts.js'

/**
 * `kind: 'rentenbezug'`: the pension payer's statement of what it reported to the Finanzverwaltung
 * (§ 22a EStG), read by a fixed rule into drafts for the pension mask (Anlage R) of the person it names.
 * The age at the start of the pension is not printed and stays the user's to enter.
 */
@Injectable()
export class PensionNoticeParseStrategy implements DocumentParseStrategy, OnModuleInit {
  readonly kind = 'rentenbezug' as const

  constructor(
    @Inject(DocumentParseRegistry) private readonly registry: DocumentParseRegistry,
    @Inject(DOCUMENT_STAGING) private readonly staging: DocumentStaging,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(LinkService) private readonly linkService: LinkService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this)
  }

  async parse(userId: string, dto: ParseReceiptDto): Promise<ParseReceiptResponseDto> {
    const rawText = dto.rawText ?? ''
    const read = parsePensionNotice(rawText)
    await this.auditService.append({ userId, action: 'READ', resource: 'beleg_analyse' })
    const year = receiptFilingYear(read.taxYear, dto.taxYear) ?? dto.taxYear
    // Whose pension it is: the chat's person, else the name printed (only one person's name may fit; ADR-0092).
    const household = await this.staging.householdNames(userId, year)
    const person = dto.person ?? (household.B === null ? holderWithoutPartner(rawText, household.A) : certificateHolderPerson(rawText, household))
    const recordable = person === 'A' || (person === 'B' && household.B?.recordable === true)
    const dataUser = person !== null && recordable ? await this.linkService.dataUser(userId, year, person) : null
    return stageTaxDocument(
      this.staging,
      userId,
      dto,
      {
        kind: this.kind,
        taxYear: read.taxYear,
        fields: [{ field: 'rentenart', value: read.kind ?? undefined }, ...PENSION_FIELDS.map((field) => ({ field, value: read.fields[field] }))],
      },
      { screen: 'rente', sourceId: 'estg-22a', title: 'die Rentenbezugsmitteilung', person, dataUser },
    )
  }
}
