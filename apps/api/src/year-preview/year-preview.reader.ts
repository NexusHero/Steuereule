import { Inject, Injectable } from '@nestjs/common'
import type { AdvisorYearPreviewReading } from '@steuereule/core'
import type { YearPreviewReader } from '../advisor/year-preview.port.js'
import { YearPreviewService } from './year-preview.service.js'

/**
 * The preview as the owl and MCP read it (ADR-0129): the running year by the preview's own clock, and the
 * computation the app's route runs, so all three name the same values. Each caller audits its own read.
 */
@Injectable()
export class RunningYearPreviewReader implements YearPreviewReader {
  constructor(@Inject(YearPreviewService) private readonly service: YearPreviewService) {}

  assumptions(userId:string,year:number) {
    return this.service.assumptions(userId,year)
  }

  read(userId: string): Promise<AdvisorYearPreviewReading> {
    return this.service.preview(userId, this.service.runningYear())
  }
}
