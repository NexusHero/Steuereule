import type { YearHistoryResponseDto } from '@steuereule/api-client'
import { HISTORY_RESPONSE, NO_INSIGHTS } from './test-history-fixture'

/** ADR-0120: the insights across the years of the example household, in the wire shape of `GET /v1/verlauf` (`trends`). */
export type TrendsFixture = YearHistoryResponseDto['trends']

export const TRENDS: TrendsFixture = {
  taxRate: [
    { year: 2023, split: { kind: 'none', reason: 'veranlagungsart-gewechselt' } },
    {
      year: 2024,
      split: {
        kind: 'split',
        fromYear: 2023,
        toYear: 2024,
        filingType: 'zusammen',
        rateFrom: 13.8,
        rateTo: 13.0,
        change: -0.8,
        parts: { tariff: -0.4, income: 0.3, deductions: -0.6, other: -0.1 },
        steps: [
          { step: 'start', rate: 13.8 },
          { step: 'tariff', rate: 13.4 },
          { step: 'income', rate: 13.7 },
          { step: 'deductions', rate: 13.1 },
        ],
      },
    },
  ],
  real: {
    source: 'Statistisches Bundesamt, Tabelle 61111-0001 (Verbraucherpreisindex)',
    dataYear: 2025,
    referenceYear: 2025,
    years: [
      { year: 2024, brutto: { tier: 'bescheid', value: 98600, referenceYear: 2025 }, netto: { tier: 'bescheid', value: 74100, referenceYear: 2025 } },
      { year: 2025, brutto: { tier: 'schaetzung', range: { from: 99000, to: 101000 }, referenceYear: 2025 }, netto: null },
      { year: 2026, brutto: null, netto: null },
    ],
  },
  // ADR-0126: the analyses exist for Bescheid years only; 2024 is the example household's.
  analysis: [
    {
      year: 2024,
      realNet: [
        { person: 'beide', nominalEur: 61391, realEur: 74100, referenceYear: 2025 },
        { person: 'A', nominalEur: 34991, realEur: 44100, referenceYear: 2025 },
        { person: 'B', nominalEur: 26400, realEur: 30000, referenceYear: 2025 },
      ],
      extraThousand: [
        { person: 'A', result: { incomeTaxEur: 300, soliEur: 0, churchTaxEur: 24, socialEur: 205, socialBasis: 'grenzen', provisionDeductionEur: 188, extraEur: 1000, netEur: 471 } },
        { person: 'B', result: { incomeTaxEur: 300, soliEur: 0, churchTaxEur: 0, socialEur: 205, socialBasis: 'durchschnitt', provisionDeductionEur: null, extraEur: 1000, netEur: 495 } },
      ],
      waterfall: {
        withoutReductionsEur: 16800,
        steps: [
          { key: 'werbungskosten', amountEur: 1300, source: 'bescheid' },
          { key: 'vorsorge', amountEur: 2100, source: 'bescheid' },
          { key: 'kinderfreibetrag', amountEur: 400, source: 'erklaerung' },
          { key: 'steuerermaessigung', amountEur: 710, source: 'bescheid' },
        ],
        assessedTaxEur: 12290,
        enteredSavingEur: 1800,
      },
      waterfallMissing: null,
      exchangeRate: [{ person: 'A', rate: 0.9365, previousRate: 0.9622, result: { grossEur: 1500, socialEur: 190, taxEur: 480, netEur: 830 } }],
      perHour: { activeMinutes: 0, savingEur: 1800, perHourEur: null },
    },
  ],
  coldProgression: [
    { year: 2024, result: { kind: 'computed', priceChange: 2.2, taxAtNewTariff: 12480, taxRaised: 12290, amount: 190 } },
    { year: 2023, result: { kind: 'none', reason: 'veranlagungsart-gewechselt' } },
  ],
  couples: {
    points: [
      { year: 2022, filedAs: 'einzel', approximate: false, advantage: { kind: 'exact', value: 640 }, better: 'zusammen' },
      { year: 2023, filedAs: 'zusammen', approximate: true, advantage: { kind: 'range', range: { from: 940, to: 1180 } }, better: 'zusammen' },
      { year: 2024, filedAs: 'zusammen', approximate: true, advantage: { kind: 'exact', value: -120 }, better: 'einzel' },
    ],
    unavailable: [
      { year: 2021, reason: 'unvollstaendig' },
      { year: 2020, reason: 'tarif-fehlt' },
    ],
  },
  refundWaits: [
    { year: 2023, wait: { year: 2023, months: 14, from: '2023-07-01', to: '2024-09-14' }, allowanceHint: null },
    { year: 2024, wait: { year: 2024, months: 11, from: '2024-07-01', to: '2025-06-02' }, allowanceHint: { excess: 2400, taxSaved: 760, mostOfRefund: true, suggestAllowance: true } },
    { year: 2022, wait: { year: 2022, months: 0, from: '2022-07-01', to: '2022-07-20' }, allowanceHint: { excess: 100, taxSaved: 20, mostOfRefund: false, suggestAllowance: false } },
  ],
  unusualPositions: [{ year: 2026, positions: [{ position: 'arbeitsmittelA', value: 2600, median: 1000, basedOnYears: [2025, 2024, 2023] }] }],
  statistics: [{ year: 2025, source: 'Destatis 73111-08', dataYear: 2022, hints: [{ person: 'A', grossWage: 58300, workExpenses: 1230, average: 1480, class: { lowerBoundEur: 50000, upperBoundEur: 60000 } }] }],
  balance: {
    incomeTaxAssessed: { sum: 36069, years: [2022, 2023, 2024] },
    incomeTaxEstimated: { range: { from: 12870, to: 13000 }, years: [2025] },
    refundsReceived: { sum: 1412, years: [2022, 2023, 2024] },
    backPayments: { sum: 0, years: [] },
    yearsWithoutFigures: [2026],
    owl: { since: '2026-10-05', sum: { from: 250, to: 390 }, count: 2 },
  },
  pensionRoom: [
    { year: 2025, person: null, open: false, cap: 29344, entered: 4200, room: 25144, whatIf: null },
    { year: 2026, person: null, open: true, cap: 30826, entered: 0, room: 30826, whatIf: { extraEur: 1000, saving: { from: 280, to: 330 } } },
  ],
  pensionRoomUnavailable: [],
}

export const HISTORY_WITH_TRENDS: YearHistoryResponseDto = { ...HISTORY_RESPONSE, trends: TRENDS }
export const HISTORY_NO_TRENDS: YearHistoryResponseDto = { ...HISTORY_RESPONSE, trends: NO_INSIGHTS.trends }
