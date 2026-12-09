import { Global, Module } from '@nestjs/common'
import { YEAR_PREVIEW_READER } from '../advisor/year-preview.port.js'
import { YearPreviewModule } from './year-preview.module.js'
import { RunningYearPreviewReader } from './year-preview.reader.js'

/**
 * Binds the preview of the running year (ADR-0129) for the advisor and MCP, which stand beside it. Global,
 * imported once by AppModule, as YearHistoryPortsModule binds the Verlauf's analyses.
 */
@Global()
@Module({
  imports: [YearPreviewModule],
  providers: [RunningYearPreviewReader, { provide: YEAR_PREVIEW_READER, useExisting: RunningYearPreviewReader }],
  exports: [YEAR_PREVIEW_READER],
})
export class YearPreviewPortsModule {}
