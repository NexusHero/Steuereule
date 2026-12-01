/**
 * Second implementation, written for the test (not BMF output): the tariff routine UPTAB and the
 * Solidaritätszuschlag routine MSOLZ of the BMF
 * "Programmablaufplan für die maschinelle Berechnung der vom Arbeitslohn einzubehaltenden Lohnsteuer"
 * (PAP), transcribed from the official documents listed per year below. It is deliberately written
 * differently from `tarif.ts`: every amount is an exact decimal held as a BigInt, and the PAP's own
 * comparisons ("X < GFB + 1", "X < 17444") and rounding steps (Y to 6 decimals, ST to whole euros,
 * SolZ to cents) are followed literally, so a float artefact or an off-by-one at a zone boundary in
 * the core shows up as a mismatch.
 *
 * What it can find: rounding and float errors, off-by-one at zone boundaries, a transcription that differs between
 * this file and tarif.ts. What it cannot find: a coefficient that is wrong in both places, since one person copied
 * both from the same documents. That is what the literal values of the BMF Steuerrechner in
 * bmf-reference.<year>.json (reference.test.ts) are for, and, for the years the BMF publishes it, the BMF's own pseudocode
 * in bmf-pap-xml/ (pap-xml.test.ts reads the coefficients from it). The PAP's Lohnsteuer part is not transcribed: the core
 * computes no Lohnsteuer.
 *
 * Test-only: nothing outside `*.test.ts` may import this file.
 */
import type { IncomeTaxYear } from '../tax-years'

export interface PapSource {
  /** Title and version as printed on the document. */
  readonly document: string
  readonly url: string
  /** Name of the tariff routine in the document. */
  readonly routine: string
}

export interface PapTariff {
  readonly source: PapSource
  /** Grundfreibetrag (GFB), whole euros. */
  readonly gfb: number
  /** First X of zone 3 ("X < zone3From" ends zone 2); zone 3 starts its Y at zone3From − 1. */
  readonly zone3From: number
  /** First X of zone 4. */
  readonly zone4From: number
  /** First X of zone 5 (277.826 in every year). */
  readonly zone5From: number
  /** Coefficients in cents (two decimals in the PAP). */
  readonly zone2Factor: number
  readonly zone3Factor: number
  readonly zone3Constant: number
  readonly zone4Subtrahend: number
  readonly zone5Subtrahend: number
  /** Freigrenze SolZ (SOLZFREI) for one person, whole euros; the PAP multiplies it by KZTAB. */
  readonly solzFrei: number
}

const BMF_PAP = 'https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/'

export const PAP_TARIFFS: Readonly<Record<IncomeTaxYear, PapTariff>> = {
  2022: {
    source: {
      document: 'Geänderte Programmablaufpläne für den Lohnsteuerabzug 2022 (Anwendung ab dem 1. Juni 2022), Anlage 1, Stand: 20.5.2022 (endgültig)',
      url: `${BMF_PAP}2022-05-20-geaenderte-PAP-2022-anwendung-ab-01-06-2022-anlage-1.pdf`,
      routine: 'UPTAB22',
    },
    gfb: 10347,
    zone3From: 14927,
    zone4From: 58597,
    zone5From: 277826,
    zone2Factor: 108867,
    zone3Factor: 20643,
    zone3Constant: 86932,
    zone4Subtrahend: 933645,
    zone5Subtrahend: 1767120,
    solzFrei: 16956,
  },
  2023: {
    source: {
      document: 'Geänderte Programmablaufpläne für den Lohnsteuerabzug ab dem 1. Juli 2023, Anlage 1, Stand: 19.6.2023 (endgültig)',
      url: `${BMF_PAP}2023-06-09-geaenderte-PAP-2023-anwendung-ab-dem-1-juli-2023-anlage-1.pdf`,
      routine: 'UPTAB23',
    },
    gfb: 10908,
    zone3From: 16000,
    zone4From: 62810,
    zone5From: 277826,
    zone2Factor: 97918,
    zone3Factor: 19259,
    zone3Constant: 96653,
    zone4Subtrahend: 997298,
    zone5Subtrahend: 1830773,
    solzFrei: 17543,
  },
  // § 32a EStG 2024 as amended by the Gesetz zur steuerlichen Freistellung des Existenzminimums 2024
  // (Grundfreibetrag 11.784 €). The January 2024 PAP (Stand 3.11.2023) still used 11.604 €; the
  // December 2024 PAP carries both and computes the assessment tariff with UPTAB24N.
  2024: {
    source: {
      document: 'Programmablaufpläne für den Lohnsteuerabzug für Dezember 2024, Anlage 1, Stand: 18.10.2024 (endgültig)',
      url: `${BMF_PAP}2024-10-18-PAP-Dez-2024-anl-1.pdf`,
      routine: 'UPTAB24N',
    },
    gfb: 11784,
    zone3From: 17006,
    zone4From: 66761,
    zone5From: 277826,
    zone2Factor: 95480,
    zone3Factor: 18119,
    zone3Constant: 99121,
    zone4Subtrahend: 1063631,
    zone5Subtrahend: 1897106,
    // The December 2024 PAP resets SOLZFREI to 18.130 € (§ 3 Abs. 3 SolZG 2024).
    solzFrei: 18130,
  },
  2025: {
    source: {
      document: 'BMF pseudocode Lohnsteuer2025 (PAP version 1.0, Stand: 2025-09-17, ITZBund)',
      url: 'https://www.bmf-steuerrechner.de/javax.faces.resource/daten/xmls/Lohnsteuer2025.xml.xhtml',
      routine: 'UPTAB25',
    },
    gfb: 12096,
    zone3From: 17444,
    zone4From: 68481,
    zone5From: 277826,
    zone2Factor: 93230,
    zone3Factor: 17664,
    zone3Constant: 101513,
    zone4Subtrahend: 1091192,
    zone5Subtrahend: 1924667,
    solzFrei: 19950,
  },
  2026: {
    source: {
      document: 'BMF pseudocode Lohnsteuer2026 (PAP version 1.0, Stand: 2025-10-23, ITZBund)',
      url: 'https://www.bmf-steuerrechner.de/javax.faces.resource/daten/xmls/Lohnsteuer2026.xml.xhtml',
      routine: 'UPTAB26',
    },
    gfb: 12348,
    zone3From: 17800,
    zone4From: 69879,
    zone5From: 277826,
    zone2Factor: 91451,
    zone3Factor: 17310,
    zone3Constant: 103487,
    zone4Subtrahend: 1113563,
    zone5Subtrahend: 1947038,
    solzFrei: 20350,
  },
}

const big = BigInt

/** floor(a / b) for b > 0, also for negative a. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b
  return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q
}

/**
 * UPTAB: tax in whole euros for X (whole euros) and KZTAB (1 Grundtarif, 2 Splitting), the way the
 * PAP computes it. Y is kept in millionths (6 decimals, rounded down), RW in exact fractions, ST
 * rounded down to whole euros before the multiplication by KZTAB.
 */
export function papTariff(x: number, kztab: 1 | 2, t: PapTariff): number {
  if (!Number.isInteger(x) || x < 0) throw new RangeError('X must be a non-negative whole number of euros')
  const X = big(x)
  let st: bigint
  if (X < big(t.gfb) + 1n) {
    st = 0n
  } else if (X < big(t.zone3From)) {
    // Y = (X − GFB) / 10000, 6 decimals rounded down → Y in millionths.
    const y = floorDiv((X - big(t.gfb)) * 1_000_000n, 10_000n)
    // RW = Y × factor + 1400 → millionths × cents = 1e-8 units.
    const rw = y * big(t.zone2Factor) + 1400n * 100_000_000n
    // ST = RW × Y → 1e-14 units, rounded down to whole euros.
    st = floorDiv(rw * y, 100_000_000_000_000n)
  } else if (X < big(t.zone4From)) {
    const y = floorDiv((X - big(t.zone3From - 1)) * 1_000_000n, 10_000n)
    const rw = (y * big(t.zone3Factor) + 2397n * 100_000_000n) * y
    // RW + constant: constant in cents → 1e-14 units.
    st = floorDiv(rw + big(t.zone3Constant) * 1_000_000_000_000n, 100_000_000_000_000n)
  } else if (X < big(t.zone5From)) {
    st = floorDiv(X * 42n - big(t.zone4Subtrahend), 100n)
  } else {
    st = floorDiv(X * 45n - big(t.zone5Subtrahend), 100n)
  }
  return Number(st * big(kztab))
}

/** Income tax for a taxable income (euros, may carry cents) as the PAP would: X = ZVE / KZTAB rounded down. */
export function papIncomeTax(zvE: number, kztab: 1 | 2, t: PapTariff): number {
  if (zvE < 1) return 0
  return papTariff(Math.floor(zvE / kztab), kztab, t)
}

/**
 * MSOLZ for an annual assessment basis JBMG in whole euros: 5,5 % rounded down to cents, at most
 * 11,9 % of the part above SOLZFREI × KZTAB rounded down to cents, nothing at or below the limit.
 * Returns cents.
 */
export function papSoliInCents(jbmg: number, kztab: 1 | 2, t: PapTariff): number {
  if (!Number.isInteger(jbmg) || jbmg < 0) throw new RangeError('JBMG must be a non-negative whole number of euros')
  const free = big(t.solzFrei) * big(kztab)
  const basis = big(jbmg)
  if (!(basis > free)) return 0
  const full = floorDiv(basis * 5_5n * 100n, 1000n) // 5,5 % in cents: basis × 5.5 / 100 × 100
  const reduced = floorDiv((basis - free) * 11_9n * 100n, 1000n)
  return Number(reduced < full ? reduced : full)
}
