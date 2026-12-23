// The insights of the Verlauf (ADR-0099) over empty fakes, for tests that exercise the Verlauf for
// something else and need no children, Anlagen or receipts.
import type { CommuteRepository } from '../../src/commute/commute.repository.js'
import { YearHistoryInsightsService } from '../../src/year-history/year-history-insights.service.js'
import { NO_HISTORY_REFERENCE_DATA } from '../../src/year-history/history-reference-data.js'
import { YearHistoryTrendsService } from '../../src/year-history/trends/year-history-trends.service.js'
import { FakeActiveTimeRepository } from './fake-active-time.repository.js'
import { FakeOwlEffectRepository } from './fake-owl-effect.repository.js'
import { NO_TAX_ESTIMATE } from './no-tax-estimate.js'
import { FakeCapitalRepository } from './fake-capital.repository.js'
import { FakeChildRepository } from './fake-child.repository.js'
import { FakePensionRepository } from './fake-pension.repository.js'
import { FakeReceiptRepository } from './fake-receipt.repository.js'
import { FakeRentalRepository } from './fake-rental.repository.js'

export function emptyYearHistoryInsights(commute: CommuteRepository): YearHistoryInsightsService {
  return new YearHistoryInsightsService(new FakeChildRepository(), new FakeCapitalRepository(), new FakePensionRepository(), new FakeRentalRepository(), commute, new FakeReceiptRepository())
}

/** The insights across the years (ADR-0120) over an empty record of the owl's effect and no reference tables. */
export function emptyYearHistoryTrends(): YearHistoryTrendsService {
  return new YearHistoryTrendsService(new FakeOwlEffectRepository(), new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, NO_HISTORY_REFERENCE_DATA)
}
