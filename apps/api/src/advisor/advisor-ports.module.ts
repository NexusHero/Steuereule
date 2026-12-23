import { Global, Module } from '@nestjs/common'
import { CAPITAL_DRAFTS } from '../capital/capital.repository.js'
import { AdvisorDrafts } from './advisor-drafts.js'
import { DOCUMENT_STAGING } from '../receipt/document-staging.port.js'
import { AdvisorDocumentStaging } from './staging/advisor-document-staging.js'
import { AdvisorModule } from './advisor.module.js'

/**
 * Binds the port that the document readers below the advisor own (ADR-0102): the receipt module, the
 * business receipts and the scanners stage their drafts as owl messages, but the advisor reads their
 * records, so none of them can import AdvisorModule. Global, and imported once by AppModule, it is the
 * composition root's binding: the readers name only DOCUMENT_STAGING.
 */
@Global()
@Module({
  imports: [AdvisorModule],
  providers: [{ provide: CAPITAL_DRAFTS, useExisting: AdvisorDrafts }, { provide: DOCUMENT_STAGING, useExisting: AdvisorDocumentStaging }],
  exports: [DOCUMENT_STAGING, CAPITAL_DRAFTS],
})
export class AdvisorPortsModule {}
