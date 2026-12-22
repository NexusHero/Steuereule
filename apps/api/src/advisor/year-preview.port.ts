import type { AdvisorYearPreviewReading } from '@steuereule/core'

/**
 * The preview of the running tax year for the owl's chat and the MCP tool (ADR-0129). The preview reads the
 * estimate the advisor reads too, so the advisor owns this port and YearPreviewPortsModule binds it in the
 * composition root (ADR-0102).
 */
export interface YearPreviewReader {
  assumptions?(userId:string,year:number):Promise<unknown>
  read(userId: string): Promise<AdvisorYearPreviewReading>
}

export const YEAR_PREVIEW_READER = Symbol('YEAR_PREVIEW_READER')
