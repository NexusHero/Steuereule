/**
 * The legal parameters of the tariff, one entry per tax year: the coefficients of § 32a Abs. 1 EStG and the
 * exemption limits of § 3 Abs. 3 SolZG. Adding a year means adding to the two tables here and nothing else;
 * the formulas in `tarif.ts` do not change.
 */
export type IncomeTaxYear = 2022 | 2023 | 2024 | 2025 | 2026

export interface TariffCoefficients {
  readonly basicAllowance: number
  readonly zone2Upper: number
  readonly zone2C1: number
  readonly zone2C2: number
  readonly zone3Upper: number
  readonly zone3C1: number
  readonly zone3C2: number
  readonly zone3Const: number
  readonly zone4Upper: number
  readonly zone4Rate: number
  readonly zone4Sub: number
  readonly zone5Rate: number
  readonly zone5Sub: number
}

/**
 * § 32a Abs. 1 EStG per Veranlagungszeitraum. Sources of each year:
 * - 2026: checked against the current text of § 32a Abs. 1 EStG on gesetze-im-internet.de (Grundfreibetrag
 *   12.348 €, applicable from VZ 2026 by § 52 Abs. 1 EStG). The amending law and its BGBl reference: source to verify.
 * - 2022, 2024, 2025: amending law and BGBl reference: source to verify (expected: Steuerentlastungsgesetz 2022;
 *   for 2024 and 2025 the Steuerfortentwicklungsgesetz — not confirmed on an official page).
 * - 2023: Inflationsausgleichsgesetz (see below); its BGBl reference: source to verify.
 */
export const TAX_YEARS: Readonly<Record<IncomeTaxYear, TariffCoefficients>> = {
  2022: {
    basicAllowance: 10347,
    zone2Upper: 14926,
    zone2C1: 1088.67,
    zone2C2: 1400,
    zone3Upper: 58596,
    zone3C1: 206.43,
    zone3C2: 2397,
    zone3Const: 869.32,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 9336.45,
    zone5Rate: 0.45,
    zone5Sub: 17671.2,
  },
  2023: {
    basicAllowance: 10908,
    zone2Upper: 15999,
    // § 32a EStG 2023 (Inflationsausgleichsgesetz): 979,18 / 192,59 / 966,53. The 2021 values
    // stood here before and overstated the tax between 10.909 € and 62.809 € (#450 Teil 6).
    zone2C1: 979.18,
    zone2C2: 1400,
    zone3Upper: 62809,
    zone3C1: 192.59,
    zone3C2: 2397,
    zone3Const: 966.53,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 9972.98,
    zone5Rate: 0.45,
    zone5Sub: 18307.73,
  },
  2024: {
    basicAllowance: 11784,
    zone2Upper: 17005,
    zone2C1: 954.8,
    zone2C2: 1400,
    zone3Upper: 66760,
    zone3C1: 181.19,
    zone3C2: 2397,
    zone3Const: 991.21,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 10636.31,
    zone5Rate: 0.45,
    zone5Sub: 18971.06,
  },
  2025: {
    basicAllowance: 12096,
    zone2Upper: 17443,
    zone2C1: 932.3,
    zone2C2: 1400,
    zone3Upper: 68480,
    zone3C1: 176.64,
    zone3C2: 2397,
    zone3Const: 1015.13,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 10911.92,
    zone5Rate: 0.45,
    zone5Sub: 19246.67,
  },
  2026: {
    basicAllowance: 12348,
    zone2Upper: 17799,
    zone2C1: 914.51,
    zone2C2: 1400,
    zone3Upper: 69878,
    zone3C1: 173.1,
    zone3C2: 2397,
    zone3Const: 1034.87,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 11135.63,
    zone5Rate: 0.45,
    zone5Sub: 19470.38,
  },
}

/** Solidaritätszuschlag-Freigrenzen (§3 Abs. 3 SolZG) je Jahr: Einzel- / Zusammenveranlagung. */
export interface SoliExemptionLimits {
  readonly single: number
  readonly joint: number
}

/**
 * § 3 Abs. 3 SolZG per year. 2026: 20.350 € checked against the current § 3 Abs. 3 Satz 1 Nr. 2 SolZG on
 * gesetze-im-internet.de; the amending laws of every year and their BGBl references: source to verify.
 */
export const SOLI_EXEMPTION_LIMITS: Readonly<Record<IncomeTaxYear, SoliExemptionLimits>> = {
  2022: { single: 16956, joint: 33912 },
  2023: { single: 17543, joint: 35086 },
  2024: { single: 18130, joint: 36260 },
  2025: { single: 19950, joint: 39900 },
  2026: { single: 20350, joint: 40700 },
}
