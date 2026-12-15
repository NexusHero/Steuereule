import type { AdvisorHistoryAnalysisReading } from '@steuereule/core'

/**
 * The Verlauf's analyses for the owl's chat and the MCP tool (ADR-0126). The Verlauf reads the advisor's records, so
 * the advisor owns this port and YearHistoryPortsModule binds it in the composition root (ADR-0102).
 */
export interface HistoryAnalysisReader {
  filingState(userId: string, year: number): Promise<{ filed: boolean; assessed: boolean }>
  read(userId: string): Promise<AdvisorHistoryAnalysisReading>
}

export const HISTORY_ANALYSIS_READER = Symbol('HISTORY_ANALYSIS_READER')
