import { Global, Module } from '@nestjs/common'
import { DOCUMENT_STAGING } from '../receipt/document-staging.port.js'
import { AdvisorDocumentStaging } from './advisor-document-staging.js'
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
  providers: [{ provide: DOCUMENT_STAGING, useExisting: AdvisorDocumentStaging }],
  exports: [DOCUMENT_STAGING],
})
export class AdvisorPortsModule {}
