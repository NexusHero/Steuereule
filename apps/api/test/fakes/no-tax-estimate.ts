import type { TaxEstimateService } from '../../src/tax-estimate/tax-estimate.service.js'

/** An estimate that is never a range: for tests of the Verlauf that need no declaration beside the Bescheid. */
export const NO_TAX_ESTIMATE = { getState: async () => ({ kind: 'offen', missing: [] }) } as unknown as TaxEstimateService
