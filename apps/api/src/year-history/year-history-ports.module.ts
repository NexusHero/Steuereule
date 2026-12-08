import { Global, Module } from '@nestjs/common'
import { HISTORY_ANALYSIS_READER } from '../advisor/history-analysis.port.js'
import { YearHistoryAnalysisReader } from './history-analysis.reader.js'
import { YearHistoryModule } from './year-history.module.js'

/**
 * Binds the Verlauf's analyses for the readers that the Verlauf itself depends on (the advisor) or that stand beside
 * it (MCP). Global, imported once by AppModule, as AdvisorPortsModule binds the document staging.
 */
@Global()
@Module({
  imports: [YearHistoryModule],
  providers: [{ provide: HISTORY_ANALYSIS_READER, useExisting: YearHistoryAnalysisReader }],
  exports: [HISTORY_ANALYSIS_READER],
})
export class YearHistoryPortsModule {}
