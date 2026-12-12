import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { LinkModule } from '../link/link.module.js'
import { ReceiptModule } from '../receipt/receipt.module.js'
import { CapitalCertificateParseStrategy } from './capital-certificate.parse-strategy.js'
import { PensionNoticeParseStrategy } from './pension-notice.parse-strategy.js'
import { PrepaymentNoticeParseStrategy } from './prepayment-notice.parse-strategy.js'

/**
 * Reading three German tax documents from an upload: the bank's Steuerbescheinigung, the pension payer's
 * Rentenbezugsmitteilung and the Vorauszahlungsbescheid. Registers their strategies in the receipt module's
 * registry; none of the modules it uses depends on it.
 */
@Module({
  imports: [AuditModule, LinkModule, ReceiptModule],
  providers: [CapitalCertificateParseStrategy, PensionNoticeParseStrategy, PrepaymentNoticeParseStrategy],
})
export class TaxDocumentScanModule {}
