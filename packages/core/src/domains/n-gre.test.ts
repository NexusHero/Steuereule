import { swissContributionConflict, swissPremiumMissing } from './n-gre'
import { describe, expect, it } from 'vitest'
import { annexNGreAmounts, type NGreInput } from './n-gre'

const INPUT: NGreInput = {
  grossWageChf: 100000,
  familienzulagenChf: 2400,
  ahvContributionsChf: 6600,
  withholdingTaxChf: 4500,
  krankentaggeldChf: 300,
  pkArbeitnehmerChf: 5000,
  pkArbeitgeberChf: 6000,
  rate: 1.065,
}

describe('Anlage N-Gre — Arbeitslohn and the Swiss social contributions (Zeilen 6–25, 75–88)', () => {
  it('limits the credit in rappen and converts Kz 135 once before rounding the assessment', () => {
    const below = annexNGreAmounts({ ...INPUT, familienzulagenChf: 0, grossWageChf: 100010, withholdingTaxChf: 4500.44 })
    expect(below.chf.z25).toBe(4500.44)
    expect(below.eur.z25).toBe(4792.97)
    expect(below.assessed.withholdingTaxEur).toBe(4793)
    const above = annexNGreAmounts({ ...INPUT, familienzulagenChf: 0, grossWageChf: 100019.99, withholdingTaxChf: 4501 })
    expect(above.chf.z25).toBe(4500.89)
    expect(above.eur.z25).toBe(4793.45)
    expect(above.assessed.withholdingTaxEur).toBe(4794)
  })

  it('retains the reported withholding on the form and estimates the credit only on assessed Swiss receipts', () => {
    const result = annexNGreAmounts(INPUT)
    expect(result.chf.z25).toBe(4500)
    expect(result.assessed.withholdingTaxEur).toBe(4678)
    expect(annexNGreAmounts({ ...INPUT, withholdingTaxChf: 100 }).assessed.withholdingTaxEur).toBe(107)
    expect(annexNGreAmounts({ ...INPUT, familienzulagenChf: 100000 }).assessed.withholdingTaxEur).toBe(0)
  })

  it('derives the wage lines: Familienzulagen are tax-free, the Abzugssteuer is capped at 4,5 %', () => {
    const { chf } = annexNGreAmounts(INPUT)
    expect(chf).toMatchObject({ z6: 100000, z8: 2400, z15: 97600, z23: 97600, z25: 4500 })
    expect(annexNGreAmounts({ ...INPUT, withholdingTaxChf: 9000 }).chf.z25).toBe(4500)
  })

  it('deducts nothing for an answer under which the daily benefit is wage, even when an amount is stored', () => {
    const stored = { ...INPUT, taggeldQuelle: 'eigenerAnspruch' as const, steuerfreiesKrankentaggeldChf: 3853, steuerfreiesUnfalltaggeldChf: 1000 }
    for (const taggeldQuelle of ['lohnfortzahlung', 'kein'] as const) {
      const { chf } = annexNGreAmounts({ ...stored, taggeldQuelle })
      expect(chf).toMatchObject({ z9: 0, z10: 0, z15: 97600, z76: 2400 })
    }
    expect(annexNGreAmounts({ ...stored, taggeldQuelle: 'eigenerAnspruch' }).chf).toMatchObject({ z9: 3853, z10: 1000 })
    expect(annexNGreAmounts(stored).chf).toMatchObject({ z9: 3853, z10: 1000 })
  })

  it('applies the rates printed on the form to the Bemessungsgrundlage (Zeile 77)', () => {
    const { chf } = annexNGreAmounts(INPUT)
    expect(chf).toMatchObject({ z75: 100000, z76: 2400, z77: 97600, z78: 244, z79: 1074, z83: 4929 })
  })

  it('NBUV is what Ziffer 9 holds beyond AHV/IV/EO/ALV; half of it counts (Zeile 81)', () => {
    const { chf } = annexNGreAmounts(INPUT)
    // 6600 − (4929 + 244 + 1074) = 353 → 50 % = 177
    expect(chf).toMatchObject({ z80: 300, z81: 177, z82: 244 + 1074 + 300 + 177 })
    expect(annexNGreAmounts({ ...INPUT, ahvContributionsChf: 5000 }).chf.z81).toBe(0)
  })

  it('sums the employee and employer contributions (Kz 300 / Kz 304)', () => {
    const { chf } = annexNGreAmounts(INPUT)
    expect(chf).toMatchObject({ z84: 5000, z85: 4929 + 5000, z86: 4929, z87: 6000, z88: 4929 + 6000 })
  })

  it('caps the ALV base at 148.200 CHF', () => {
    expect(annexNGreAmounts({ ...INPUT, grossWageChf: 200000, familienzulagenChf: 0 }).chf.z79).toBe(1630)
  })

  it('converts every line with the Kurs and keeps the EUR sums consistent with their parts', () => {
    const { eur } = annexNGreAmounts(INPUT)
    expect(eur.z6).toBe(106500)
    expect(eur.z15).toBe(eur.z6 - eur.z8)
    expect(eur.z82).toBe(eur.z78 + eur.z79 + eur.z80 + eur.z81)
    expect(eur.z85).toBe(eur.z83 + eur.z84)
    expect(eur.z88).toBe(eur.z86 + eur.z87)
  })

describe('Anlage N-Gre — employer share of Krankentaggeld and NBUV (Zeilen 18, 19, 80, 81, 95–98)', () => {
  it('without an employer share nothing changes', () => {
    const without = annexNGreAmounts(INPUT)
    const withZero = annexNGreAmounts({ ...INPUT, krankentaggeldArbeitgeberProzent: 0, nbuvArbeitgeberProzent: 0 })
    expect(withZero.chf).toEqual(without.chf)
    expect(without.chf).toMatchObject({ z18: 0, z19: 0 })
  })

  it('derives the employer CHF from the employee contribution and the percentages (10 % / 90 %)', () => {
    // Employee pays 900 CHF = 90 % → employer 100 CHF = 10 %.
    const { chf, split } = annexNGreAmounts({ ...INPUT, krankentaggeldChf: 900, krankentaggeldArbeitgeberProzent: 10 })
    expect(split.dailySicknessAllowance).toEqual({ employerPercent: 10, employeePercent: 90, employerChf: 100, employeeChf: 900 })
    // The employer part is taxable wage (Z. 18 → Z. 23) and counts as a contribution (Z. 80).
    expect(chf).toMatchObject({ z18: 100, z15: 97600, z23: 97700, z80: 1000 })
  })

  it('adds the employer NBUV share to the wage (Z. 19) and halves the full NBUV contribution (Z. 81)', () => {
    // Employee NBUV 353 CHF (see above) at 50 % → employer 353 CHF.
    const { chf, split } = annexNGreAmounts({ ...INPUT, nbuvArbeitgeberProzent: 50 })
    expect(split.nbuv).toEqual({ employerPercent: 50, employeePercent: 50, employerChf: 353, employeeChf: 353 })
    expect(chf).toMatchObject({ z19: 353, z23: 97600 + 353, z81: 353 })
  })

  it('takes the employer CHF as given when the employer pays everything (100 %)', () => {
    const { chf, split } = annexNGreAmounts({
      ...INPUT,
      krankentaggeldChf: 0,
      krankentaggeldArbeitgeberProzent: 100,
      krankentaggeldArbeitgeberChf: 1200,
    })
    expect(split.dailySicknessAllowance).toEqual({ employerPercent: 100, employeePercent: 0, employerChf: 1200, employeeChf: 0 })
    expect(chf).toMatchObject({ z18: 1200, z80: 1200 })
  })

  it('counts the employer as paying 100 % when only its amount is known and the employee pays nothing', () => {
    const { split } = annexNGreAmounts({ ...INPUT, krankentaggeldChf: 0, krankentaggeldArbeitgeberChf: 378 })
    expect(split.dailySicknessAllowance).toEqual({ employerPercent: 100, employeePercent: 0, employerChf: 378, employeeChf: 0 })
    // With an own premium the share stays open: the letter does not say it.
    expect(annexNGreAmounts({ ...INPUT, krankentaggeldChf: 50, krankentaggeldArbeitgeberChf: 378 }).split.dailySicknessAllowance.employerPercent).toBe(0)
  })

  it('converts the new lines to EUR like every other line', () => {
    const { eur } = annexNGreAmounts({ ...INPUT, krankentaggeldChf: 900, krankentaggeldArbeitgeberProzent: 10 })
    expect(eur).toMatchObject({ z18: Math.round(100 * 1.065), z80: Math.round(1000 * 1.065) })
  })
})
})

describe('Anlage N-Gre — pension split into Obligatorium (Säule 2a) and Überobligatorium (Säule 2b)', () => {
  // Hand-computed after the adviser's return: employer total 7.186 CHF, of which 2.892 CHF BVG-Obligatorium.
  const PENSION: NGreInput = { ...INPUT, pkArbeitnehmerChf: 2892, pkArbeitgeberChf: 2892, pkArbeitnehmerGesamtChf: 7186, pkArbeitgeberGesamtChf: 7186 }

  it('prints the employer Überobligatorium as taxable wage (Zeile 20) and adds it to Zeile 23', () => {
    const { chf } = annexNGreAmounts(PENSION)
    // 7186 − 2892 = 4294; Zeile 23 = 100000 − 2400 + 4294 = 101894
    expect(chf).toMatchObject({ z20: 4294, z15: 97600, z23: 101894 })
  })

  it('keeps only the Obligatorium in Zeilen 84 and 87 and their sums 85 and 88', () => {
    const { chf } = annexNGreAmounts(PENSION)
    expect(chf).toMatchObject({ z84: 2892, z85: 4929 + 2892, z87: 2892, z88: 4929 + 2892 })
  })

  it('exposes the split for both sides', () => {
    expect(annexNGreAmounts(PENSION).pension).toEqual({
      employee: { mandatoryChf: 2892, overMandatoryChf: 4294 },
      employer: { mandatoryChf: 2892, overMandatoryChf: 4294 },
    })
  })

  it('without a total there is no Überobligatorium, and a total below the Obligatorium never goes negative', () => {
    expect(annexNGreAmounts(INPUT).chf.z20).toBe(0)
    expect(annexNGreAmounts({ ...PENSION, pkArbeitgeberGesamtChf: 2000 }).chf.z20).toBe(0)
  })

  it('converts Zeile 20 with the rate: 4294 × 1,065 = 4573', () => {
    expect(annexNGreAmounts(PENSION).eur.z20).toBe(4573)
  })
})

describe('Anlage N-Gre — NBUV paid entirely by the employer (Zeilen 97/98)', () => {
  it('prints 0 as the employee share even though Ziffer 9 holds more than AHV/IV/EO/ALV', () => {
    // Without the fix the 353 CHF residue of Ziffer 9 (see above) was printed as the employee share.
    const { chf, split } = annexNGreAmounts({ ...INPUT, nbuvArbeitgeberProzent: 100, nbuvArbeitgeberChf: 540 })
    expect(split.nbuv).toEqual({ employerPercent: 100, employeePercent: 0, employerChf: 540, employeeChf: 0 })
    // Zeile 19 = 540, Zeile 81 = 50 % of 540 = 270
    expect(chf).toMatchObject({ z19: 540, z81: 270, z23: 97600 + 540 })
  })

  it('puts the other half of the NBUV into the Werbungskosten (Anleitung N-Gre 2025 zu Z. 97/98, real case 2025)', () => {
    const { nbuvWorkExpenses, chf } = annexNGreAmounts({ ...INPUT, rate: 1.065, nbuvArbeitgeberProzent: 100, nbuvArbeitgeberChf: 541 })
    // 541 CHF: 271 (rounded half) in Z. 81 as a Sonderausgabe, the rest, 270, as Werbungskosten — together 100 %.
    expect(chf.z81).toBe(271)
    expect(nbuvWorkExpenses).toEqual({ chf: 270, eur: Math.round(270 * 1.065) })
  })

  it('treats the Krankentaggeld premium the same way', () => {
    const { split } = annexNGreAmounts({ ...INPUT, krankentaggeldArbeitgeberProzent: 100, krankentaggeldArbeitgeberChf: 800 })
    expect(split.dailySicknessAllowance).toMatchObject({ employeeChf: 0, employerChf: 800 })
  })
})

describe('Anlage N-Gre — tax-free Krankentaggeld (Zeilen 9 and 76)', () => {
  it('subtracts it from the wage (Zeile 9 → 15, 23) and from the social-contribution base (Zeile 76 → 77)', () => {
    const { chf } = annexNGreAmounts({ ...INPUT, taggeldQuelle: 'eigenerAnspruch' as const, steuerfreiesKrankentaggeldChf: 3853 })
    // Zeile 15 = 100000 − 2400 − 3853 = 93747; Zeile 76 = 2400 + 3853 = 6253
    expect(chf).toMatchObject({ z9: 3853, z15: 93747, z23: 93747, z76: 6253, z77: 93747 })
    // AHV/IV 5,05 % of 93747 = 4734,2 → 4734
    expect(chf.z83).toBe(4734)
  })

  it('is 0 when not given', () => {
    expect(annexNGreAmounts(INPUT).chf).toMatchObject({ z9: 0, z76: 2400 })
  })
})


describe('Anlage N-Gre — daily accident benefit of the Swiss accident insurance (Zeile 10, „SUVA – Geld“)', () => {
  it('takes it out of the wage and the contribution base exactly like the sickness benefit', () => {
    const accident = annexNGreAmounts({ ...INPUT, steuerfreiesUnfalltaggeldChf: 3853 })
    const sickness = annexNGreAmounts({ ...INPUT, taggeldQuelle: 'eigenerAnspruch' as const, steuerfreiesKrankentaggeldChf: 3853 })
    expect(accident.chf).toMatchObject({ z9: 0, z10: 3853, z15: 93747, z23: 93747, z76: 6253, z77: 93747, z83: 4734 })
    // Only the line differs: every sum and every contribution is the same as with a sickness benefit.
    expect({ ...accident.chf, z9: 0, z10: 0 }).toEqual({ ...sickness.chf, z9: 0, z10: 0 })
    expect(accident.assessed).toEqual(sickness.assessed)
  })

  it('exposes it as its own amount in CHF and EUR, beside a sickness benefit', () => {
    const { chf, eur } = annexNGreAmounts({ ...INPUT, taggeldQuelle: 'eigenerAnspruch' as const, steuerfreiesKrankentaggeldChf: 1000, steuerfreiesUnfalltaggeldChf: 2000 })
    expect(chf).toMatchObject({ z9: 1000, z10: 2000, z15: 94600, z76: 5400 })
    // 2000 CHF at 1,065
    expect(eur.z10).toBe(2130)
    expect(eur.z15).toBe(eur.z6 - eur.z8 - eur.z9 - eur.z10)
  })

  it('is 0 when not given, and nothing else changes', () => {
    expect(annexNGreAmounts(INPUT).chf.z10).toBe(0)
    expect(annexNGreAmounts({ ...INPUT, steuerfreiesUnfalltaggeldChf: 0 })).toEqual(annexNGreAmounts(INPUT))
  })
})


describe('annexNGreAmounts: as the tax office converts (ADR-0094)', () => {
  it('converts the CHF totals, rounds the wage down and the Swiss tax credit up', () => {
    // 111.750 + 6.382 + 608 + 4.470 = 123.210 CHF at 1,065: 131.218,65 € on the notice 131.218 €,
    // although the lines converted one by one add up to 131.220 €.
    const amounts = annexNGreAmounts({
      grossWageChf: 115603,
      familienzulagenChf: 0,
      taggeldQuelle: 'eigenerAnspruch',
      steuerfreiesKrankentaggeldChf: 3853,
      ahvContributionsChf: 7153,
      withholdingTaxChf: 5202,
      krankentaggeldChf: 0,
      krankentaggeldArbeitgeberChf: 6382,
      nbuvArbeitgeberChf: 608,
      pkArbeitnehmerChf: 2892,
      pkArbeitgeberChf: 2892,
      pkArbeitgeberGesamtChf: 2892 + 4470,
      rate: 1.065,
    })
    expect(amounts.chf.z23).toBe(123210)
    expect(amounts.assessed.wageEur).toBe(131218)
    // Exempt sickness benefit stays out of the estimate even when the certificate shows 5,202 CHF.
    expect(amounts.chf.z25).toBe(5202)
    expect(amounts.assessed.withholdingTaxEur).toBe(5356)
    expect(amounts.assessed.pensionEmployeeEur).toBe(9089.78)
    expect(amounts.assessed.pensionEmployerEur).toBe(9089.78)
  })
})

it('deducts the confirmed included amount exactly once, never a legacy remark or employer claim', () => {
  for (const taggeldQuelle of [null, 'lohnfortzahlung', 'arbeitgeberAnspruch', 'krankentaggeldversicherung', 'ungeklaert', 'beides'] as const) {
    expect(annexNGreAmounts({ ...INPUT, taggeldQuelle, steuerfreiesKrankentaggeldChf: 4300 }).chf.z9).toBe(0)
  }
  for (const taggeldQuelle of ['eigenerAnspruch', 'eigenerAnteil'] as const) {
    expect(annexNGreAmounts({ ...INPUT, taggeldQuelle, steuerfreiesKrankentaggeldChf: 4300 }).chf.z9).toBe(4300)
  }
})

it('catches conflicting shares, missing full premiums and mandatory contributions above the total', () => {
  expect(swissContributionConflict({ pkArbeitgeberGesamtChf: 100, pkArbeitgeberChf: 150 })).toBe(true)
  expect(swissContributionConflict({ pkArbeitnehmerGesamtChf: 0, pkArbeitnehmerChf: 50 })).toBe(true)
  expect(swissContributionConflict({ nbuvArbeitgeberProzent: 0, nbuvArbeitgeberChf: '125' })).toBe(true)
  expect(swissContributionConflict({ nbuvArbeitgeberProzent: 100 })).toBe(false)
  expect(swissPremiumMissing({ nbuvArbeitgeberProzent: 100 })).toBe(true)
  expect(swissPremiumMissing({ nbuvArbeitgeberProzent: 100, nbuvArbeitgeberChf: 15 })).toBe(false)
  const shared = { krankentaggeldChf: 900, krankentaggeldArbeitgeberProzent: 10 }
  expect(swissContributionConflict({ ...shared, krankentaggeldArbeitgeberChf: 450 })).toBe(true)
  expect(swissContributionConflict({ ...shared, krankentaggeldArbeitgeberChf: 100 })).toBe(false)
  const derived = annexNGreAmounts({ ...INPUT, ...shared })
  const confirmed = annexNGreAmounts({ ...INPUT, ...shared, krankentaggeldArbeitgeberChf: 100 })
  expect(confirmed.assessed).toEqual(derived.assessed)
})

it('adds rappen before converting the total and rounds a half euro on a printed line exactly', () => {
  const values = annexNGreAmounts({ ...INPUT, familienzulagenChf: 100, rate: 1.005, pkArbeitgeberGesamtChf: 223.01, pkArbeitgeberChf: 123.01 })
  expect(values.chf.z20).toBe(100)
  expect(values.eur.z20).toBe(101)
  expect(values.eur.z8).toBe(101)
})
