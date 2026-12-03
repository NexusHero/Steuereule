import type { GrossWageClassAverages } from './position-statistics'

/**
 * Work expenses of the Lohnsteuerfälle (each employed person on their own) by class of the gross wage, tax year 2022.
 *
 * Source: Statistisches Bundesamt (Destatis), Statistischer Bericht „Lohn- und Einkommensteuer 2022“ (EVAS 73111),
 * table 73111-08 „Bruttolohn und Werbungskosten der Lohnsteuerfälle nach Größenklassen des Bruttolohns“, published
 * 10.06.2026 (also GENESIS 73111-0006). Each row is copied as published: the lower bound of the class in euros (inclusive),
 * the number of cases with work expenses and their sum in thousand euros; the average is derived below, so a row can be
 * checked against the report line by line. The sum includes the Arbeitnehmer-Pauschbetrag of the cases that claimed no more.
 * Destatis publishes these about 3.5 years after the tax year; updated by hand when the next report appears.
 * https://www.destatis.de/DE/Themen/Staat/Steuern/Lohnsteuer-Einkommensteuer/Publikationen/Downloads-Lohn-und-Einkommenssteuern/statistischer-bericht-lohn-einkommensteuer-2140710227005.xlsx?__blob=publicationFile&v=2
 */
const ROWS_2022: readonly (readonly [lowerBoundEur: number, cases: number, sumThousandEur: number])[] = [
  [1, 2_051_862, 1_786_997.592],
  [2_500, 1_571_329, 1_931_209.569],
  [5_000, 1_350_232, 1_698_774.15],
  [7_500, 1_215_298, 1_556_520.25],
  [10_000, 1_361_741, 1_774_626.342],
  [12_500, 1_435_532, 1_926_106.507],
  [15_000, 1_521_510, 2_205_722.375],
  [17_500, 1_399_171, 2_067_538.762],
  [20_000, 1_451_288, 2_170_637.171],
  [22_500, 1_593_682, 2_462_397.667],
  [25_000, 1_669_495, 2_675_018.179],
  [27_500, 1_697_676, 2_856_655.127],
  [30_000, 1_734_239, 3_061_091.425],
  [32_500, 1_695_895, 3_120_609.521],
  [35_000, 1_716_113, 3_264_726.013],
  [37_500, 1_666_684, 3_251_451.454],
  [40_000, 1_579_943, 3_112_132.627],
  [42_500, 1_452_031, 2_906_633.807],
  [45_000, 1_293_840, 2_638_528.164],
  [47_500, 1_142_658, 2_365_714.264],
  [50_000, 1_940_446, 4_087_867.41],
  [55_000, 1_528_080, 3_321_979.117],
  [60_000, 1_216_718, 2_711_679.628],
  [65_000, 964_443, 2_209_063.002],
  [70_000, 790_535, 1_863_684.104],
  [75_000, 621_765, 1_510_396.022],
  [80_000, 485_010, 1_201_953.315],
  [85_000, 394_218, 993_959.178],
  [90_000, 326_859, 845_585.425],
  [95_000, 267_682, 699_530.445],
  [100_000, 474_771, 1_273_921.871],
  [112_500, 309_696, 861_079.846],
  [125_000, 351_813, 1_023_118.217],
  [150_000, 180_374, 559_215.715],
  [175_000, 104_672, 345_730.536],
  [200_000, 65_442, 226_101.742],
  [225_000, 44_186, 156_780.777],
  [250_000, 92_657, 358_189.892],
  [375_000, 26_014, 117_985.394],
  [500_000, 21_377, 113_254.032],
  [1_000_000, 6_552, 57_812.943],
]

export const WORK_EXPENSE_AVERAGES: GrossWageClassAverages = {
  source: 'Statistisches Bundesamt, Lohn- und Einkommensteuer 2022 (Tabelle 73111-08)',
  dataYear: 2022,
  classes: ROWS_2022.map(([lowerBoundEur, cases, sumThousandEur], i) => ({
    lowerBoundEur,
    upperBoundEur: ROWS_2022[i + 1]?.[0] ?? null,
    averageWorkExpensesEur: Math.round((sumThousandEur * 1000) / cases),
  })),
}
