import { centsFromEuro } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { homeOfficeAllowance, soliWithheldCredit, taxEstimateEmployee, taxEstimateCrossBorder } from './tax-estimate'
import { incomeTax } from '../math/tarif'

const EMPLOYED = {
  year: 2025,
  bruttoarbeitslohn: 45000,
  lohnsteuer: 6100,
  soliWithheldEur: 'derive-from-wage-tax' as const,
  sozialversicherung: 9200,
  commuterAllowance: 0,
  otherIncomeRelatedExpenses: 0,
  donations: 200,
  selfPaidKvPv: 0,
}

describe('withheld solidarity surcharge at the legacy euro boundary', () => {
  it('keeps certificate cents, including an explicit zero', () => {
    expect(soliWithheldCredit(250.50, 30_000, 2025)).toEqual({ eur: 250.50, source: 'certificate' })
    expect(soliWithheldCredit(0, 30_000, 2025)).toEqual({ eur: 0, source: 'certificate' })
  })

  it('derives the surcharge only for a missing line', () => {
    expect(soliWithheldCredit('derive-from-wage-tax', 30_000, 2025)).toEqual({ eur: 1195.95, source: 'derived-from-wage-tax' })
  })
})

describe('steuerschaetzungAngestellt', () => {
  it('uses the sum of commute and other expenses before reducing benefits by an unused allowance', () => {
    const data = { ...EMPLOYED, bruttoarbeitslohn: 800, lohnsteuer: 0, sozialversicherung: 0, commuterAllowance: 1000, wageReplacementEur: 3000 }
    expect(taxEstimateEmployee({ ...data, otherIncomeRelatedExpenses: 231 })).toMatchObject({ breakdown: { progressionIncomeEur: 3000 } })
    expect(taxEstimateEmployee({ ...data, otherIncomeRelatedExpenses: 230 })).toMatchObject({ breakdown: { progressionIncomeEur: 2570 } })
  })

  it('does not subtract a negative home-office allowance', () => {
    expect(homeOfficeAllowance(2025, -1)).toBe(0)
  })

  it('caps donations before adding childcare and compares the business limit', () => {
    const data = { ...EMPLOYED, bruttoarbeitslohn: 51230, lohnsteuer: 9000, sozialversicherung: 0, soliWithheldEur: 0, donations: 16000 }
    expect(taxEstimateEmployee(data)).toMatchObject({ specialExpenses: 10000, result: { from: 1680, to: 1680 } })
    expect(taxEstimateEmployee({ ...data, childcareDeductionEur: 4800 })).toMatchObject({ specialExpenses: 14800 })
    expect(taxEstimateEmployee({ ...data, turnoverAndPayrollEur: 4_000_000 })).toMatchObject({ specialExpenses: 16000 })
  })

  it('estimates the refund as a range around the deductible share of the social security contributions', () => {
    const estimate = taxEstimateEmployee(EMPLOYED)

    expect(estimate.kind).toBe('spanne')
    if (estimate.kind !== 'spanne') return
    const zveBestCase = 45000 - 1230 - Math.round(9200 * 0.93) - 200
    const zveWorstCase = 45000 - 1230 - Math.round(9200 * 0.91) - 200
    expect(estimate.incomeTax).toEqual({ from: incomeTax(zveBestCase, 2025), to: incomeTax(zveWorstCase, 2025) })
    expect(estimate.result).toEqual({ from: 6100 - incomeTax(zveWorstCase, 2025), to: 6100 - incomeTax(zveBestCase, 2025) })
  })

  it('uses the Entfernungspauschale once it beats the Arbeitnehmer-Pauschbetrag', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const withValue = taxEstimateEmployee({ ...EMPLOYED, commuterAllowance: 2019 })

    if (without.kind !== 'spanne' || withValue.kind !== 'spanne') throw new Error('expected a range')
    expect(withValue.result.from).toBeGreaterThan(without.result.from)
    expect(withValue.werbungskosten).toBe(2019)
    expect(without.werbungskosten).toBe(1230)
  })

  it('counts at least the Sonderausgaben-Pauschbetrag of 36 €', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, donations: 0 })

    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.specialExpenses).toBe(36)
  })

  it('never goes below zero taxable income', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, bruttoarbeitslohn: 9000, lohnsteuer: 0, sozialversicherung: 1900 })

    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.incomeTax).toEqual({ from: 0, to: 0 })
  })

  it('declines years without a tariff instead of guessing', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, year: 2019 })

    expect(estimate).toEqual({ kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' })
  })
})

const CROSS_BORDER = {
  year: 2025,
  wageEur: 96300,
  withholdingTaxEur: 4334,
  retirementProvisionEur: 9678,
  otherProvisionEur: 1782,
  healthInsuranceEur: 0,
  commuterAllowance: 0,
  donations: 0,
}

describe('steuerschaetzungGrenzgaenger', () => {
  it('compares the German tax with the creditable Swiss withholding tax', () => {
    const estimate = taxEstimateCrossBorder(CROSS_BORDER)

    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.anrechnung).toBe(4334)
    // By hand. Einkünfte: 96.300 − 1.230 (§ 9a Satz 1 Nr. 1 Buchst. a EStG) = 95.070 €. Provision: 9.678 € Altersvorsorge
    // (§ 10 Abs. 3 EStG, in full from 2023), with the 1.782 € sonstige Vorsorge 11.460 € (below the Höchstbetrag) or
    // without them. Sonderausgaben-Pauschbetrag 36 € (§ 10c EStG).
    //   zvE: 95.070 − 11.460 − 36 = 83.574 € up to 95.070 − 9.678 − 36 = 85.356 €.
    expect(estimate.taxableIncome).toEqual({ from: 83_574, to: 85_356 })
    // § 32a Abs. 1 Satz 2 Nr. 4 EStG 2025: 0,42 · zvE − 10.911,92, rounded down to the euro.
    //   83.574 €: 35.101,08 − 10.911,92 = 24.189,16 → 24.189 €; 85.356 €: 35.849,52 − 10.911,92 = 24.937,60 → 24.937 €.
    expect(estimate.incomeTax).toEqual({ from: 24_189, to: 24_937 })
    // § 4 Satz 2 SolZG, Freigrenze 19.950 € in 2025 (§ 3 Abs. 3 Satz 1 Nr. 2): 11,9 % of the excess, below 5,5 % of the tax;
    // fractions of a cent drop (§ 4 Satz 3). (24.189 − 19.950) × 11,9 % = 504,441 → 504,44 €; (24.937 − 19.950) × 11,9 % = 593,453 → 593,45 €.
    expect(estimate.solidaritaetszuschlag).toEqual({ from: 504.44, to: 593.45 })
    // Credit 4.334 € against tax and Soli: 4.334 − 24.937 − 593,45 = −21.196,45 €; 4.334 − 24.189 − 504,44 = −20.359,44 €.
    expect(estimate.result).toEqual({ from: -21_196.45, to: -20_359.44 })
  })

  it('deducts Altersvorsorge in full and sonstige Vorsorge only up to the Höchstbetrag (Anlage N-Gre Z. 82/85)', () => {
    const estimate = taxEstimateCrossBorder({ ...CROSS_BORDER, otherProvisionEur: 5000 })

    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.provision).toEqual({ from: 9678, to: 9678 + 2800 })
  })

  it('always deducts the basic health insurance, even above the Höchstbetrag', () => {
    const estimate = taxEstimateCrossBorder({ ...CROSS_BORDER, healthInsuranceEur: 4000 })

    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.provision).toEqual({ from: 9678 + 4000, to: 9678 + 4000 })
  })

  it('reduces income tax by § 35a household reduction (clamped at 0 €) and deducts § 33 extraordinary burden', () => {
    const base = taxEstimateEmployee(EMPLOYED)
    const withHousehold = taxEstimateEmployee({ ...EMPLOYED, householdReductionEur: 1200 })
    const zeroTaxClamped = taxEstimateEmployee({ ...EMPLOYED, householdReductionEur: 50000 })
    const withHealth = taxEstimateEmployee({
      ...EMPLOYED,
      healthExpensesCent: centsFromEuro(4000),
      childrenBracket: '0',
    })
    const crossWithHealth = taxEstimateCrossBorder({
      ...CROSS_BORDER,
      householdReductionEur: 600,
      healthExpensesCent: centsFromEuro(8000),
      childrenBracket: '1-2',
    })

    if (
      base.kind !== 'spanne' ||
      withHousehold.kind !== 'spanne' ||
      zeroTaxClamped.kind !== 'spanne' ||
      withHealth.kind !== 'spanne' ||
      crossWithHealth.kind !== 'spanne'
    ) {
      throw new Error('expected spans')
    }
    expect(withHousehold.incomeTax).toEqual({
      from: base.incomeTax.from - 1200,
      to: base.incomeTax.to - 1200,
    })
    expect(zeroTaxClamped.incomeTax).toEqual({ from: 0, to: 0 })
    // § 33 Abs. 3 EStG, by the steps of BFH 19.01.2017 – VI R 75/14, by hand. The estimate deducts whole euros.
    // Single, no children (5 % / 6 % / 7 %), Gesamtbetrag der Einkünfte 45.000 − 1.230 = 43.770 €:
    //   15.340 × 5 % = 767,00 € + (43.770 − 15.340) × 6 % = 1.705,80 € → zumutbare Belastung 2.472,80 €;
    //   4.000 − 2.472,80 = 1.527,20 € → 1.527 € off the taxable income.
    expect(withHealth.taxableIncome).toEqual({ from: base.taxableIncome.from - 1_527, to: base.taxableIncome.to - 1_527 })
    const singleParentWithHealth = taxEstimateEmployee({
      ...EMPLOYED,
      healthExpensesCent: centsFromEuro(4000),
      singleParent: true,
      childrenBracket: '1-2',
    })
    if (singleParentWithHealth.kind !== 'spanne') throw new Error('expected span')
    // The Entlastungsbetrag of § 24b Abs. 2 EStG (4.260 €) comes off the Summe der Einkünfte (§ 2 Abs. 3 EStG), so it
    // lowers the Gesamtbetrag der Einkünfte the zumutbare Belastung is measured on: 43.770 − 4.260 = 39.510 €.
    // One or two children (2 % / 3 % / 4 %): 15.340 × 2 % = 306,80 € + (39.510 − 15.340) × 3 % = 725,10 € → 1.031,90 €;
    //   4.000 − 1.031,90 = 2.968,10 € → 2.968 €. Off the taxable income: 4.260 + 2.968 = 7.228 €.
    expect(singleParentWithHealth.taxableIncome).toEqual({ from: base.taxableIncome.from - 7_228, to: base.taxableIncome.to - 7_228 })
    // Grenzgänger, one or two children, Gesamtbetrag der Einkünfte 96.300 − 1.230 = 95.070 €:
    //   15.340 × 2 % = 306,80 € + (51.130 − 15.340) × 3 % = 1.073,70 € + (95.070 − 51.130) × 4 % = 1.757,60 € → 3.138,10 €;
    //   8.000 − 3.138,10 = 4.861,90 € → 4.862 € off the taxable income. The § 35a reduction does not touch it.
    const crossBase = taxEstimateCrossBorder(CROSS_BORDER)
    if (crossBase.kind !== 'spanne') throw new Error('expected span')
    expect(crossWithHealth.taxableIncome).toEqual({ from: crossBase.taxableIncome.from - 4_862, to: crossBase.taxableIncome.to - 4_862 })
  })
})

describe('§ 24b Entlastungsbetrag in der Spanne (#450 Teil 6)', () => {
  it('lowers the taxable income by 4.260 € for a single parent with one child', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const single = taxEstimateEmployee({ ...EMPLOYED, singleParent: true, singleParentChildren: 1 })
    if (without.kind !== 'spanne' || single.kind !== 'spanne') throw new Error('expected a range')
    expect(single.taxableIncome.from).toBe(without.taxableIncome.from - 4260)
    expect(single.taxableIncome.to).toBe(without.taxableIncome.to - 4260)
    expect(single.result.to).toBeGreaterThan(without.result.to)
  })

  it('adds 240 € for every further child (§ 24b Abs. 2 Satz 2 EStG)', () => {
    const one = taxEstimateEmployee({ ...EMPLOYED, singleParent: true, singleParentChildren: 1 })
    const three = taxEstimateEmployee({ ...EMPLOYED, singleParent: true, singleParentChildren: 3 })
    if (one.kind !== 'spanne' || three.kind !== 'spanne') throw new Error('expected a range')
    expect(three.taxableIncome.from).toBe(one.taxableIncome.from - 480)
  })

  it('uses 4.008 € in 2022', () => {
    const without = taxEstimateEmployee({ ...EMPLOYED, year: 2022 })
    const single = taxEstimateEmployee({ ...EMPLOYED, year: 2022, singleParent: true, singleParentChildren: 1 })
    if (without.kind !== 'spanne' || single.kind !== 'spanne') throw new Error('expected a range')
    expect(single.taxableIncome.from).toBe(without.taxableIncome.from - 4008)
  })
})

describe('Homeoffice-Pauschale (§ 4 Abs. 5 Satz 1 Nr. 6c EStG, #450 Teil 6)', () => {
  it('is 6 € per home-office day', () => {
    expect(homeOfficeAllowance(2025, 100)).toBe(600)
  })

  it('stops at 210 days / 1.260 €', () => {
    expect(homeOfficeAllowance(2025, 230)).toBe(1260)
  })

  it('was 5 € per day, at most 600 € in 2022', () => {
    expect(homeOfficeAllowance(2022, 100)).toBe(500)
    expect(homeOfficeAllowance(2022, 200)).toBe(600)
  })

  it('is nothing without home-office days', () => {
    expect(homeOfficeAllowance(2025, 0)).toBe(0)
  })
})

describe('Kirchensteuer in the single estimate (#450 Teil 6F)', () => {
  const berlinEv = { membership: { kind: 'member', church: 'EV' } as const, state: 'BE' as const, postalCode: '10115', withheld: 540, children: 0 }

  it('reduces both church tax bases by the household credit, at most to zero', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, churchTax: berlinEv, householdReductionEur: 600 })
    const best = 45000 - 1230 - 8556 - 740
    const worst = 45000 - 1230 - 8372 - 740
    const due = (z: number) => Math.floor((incomeTax(z, 2025) - 600) * 9 / 100)
    expect(estimate).toMatchObject({ churchTax: { kind: 'spanne', due: { from: due(best), to: due(worst) } } })
    expect(taxEstimateEmployee({ ...EMPLOYED, churchTax: berlinEv, householdReductionEur: 50_000 }))
      .toMatchObject({ churchTax: { kind: 'spanne', due: { from: 0, to: 0 } } })
  })

  it('credits the withheld church tax against the church tax due, and deducts it as Sonderausgabe', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, churchTax: berlinEv })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    // § 10 Abs. 1 Nr. 4: 200 € donations + 540 € church tax paid
    expect(estimate.specialExpenses).toBe(740)
    const zveBest = 45000 - 1230 - Math.round(9200 * 0.93) - 740
    const zveWorst = 45000 - 1230 - Math.round(9200 * 0.91) - 740
    const dueBest = Math.floor(incomeTax(zveBest, 2025) * 0.09)
    const dueWorst = Math.floor(incomeTax(zveWorst, 2025) * 0.09)
    expect(estimate.churchTax).toEqual({ kind: 'spanne', due: { from: dueBest, to: dueWorst }, withheld: 540, capOnApplication: false })
    expect(estimate.result).toEqual({
      from: 6100 - incomeTax(zveWorst, 2025) + 540 - dueWorst,
      to: 6100 - incomeTax(zveBest, 2025) + 540 - dueBest,
    })
  })

  it('no church member: no church tax, the result as before', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const none = taxEstimateEmployee({ ...EMPLOYED, churchTax: { ...berlinEv, membership: { kind: 'none' }, withheld: null } })
    if (without.kind !== 'spanne' || none.kind !== 'spanne') throw new Error('expected a range')
    expect(none.churchTax).toEqual({ kind: 'none' })
    expect(none.result).toEqual(without.result)
  })

  it('unknown confession: "offen", and the church tax stays out of the result', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const open = taxEstimateEmployee({ ...EMPLOYED, churchTax: { ...berlinEv, membership: { kind: 'unknown' }, withheld: null } })
    if (without.kind !== 'spanne' || open.kind !== 'spanne') throw new Error('expected a range')
    expect(open.churchTax).toEqual({ kind: 'offen', reason: 'konfession-fehlt' })
    expect(open.result).toEqual(without.result)
  })

  it('a member without the LStB church tax line: "offen", not a silent 0 € credit', () => {
    const open = taxEstimateEmployee({ ...EMPLOYED, churchTax: { ...berlinEv, withheld: null } })
    if (open.kind !== 'spanne') throw new Error('expected a range')
    expect(open.churchTax).toEqual({ kind: 'offen', reason: 'einbehalt-fehlt' })
  })

  // Literal values: BMF Steuerrechner "Berechnung der Einkommensteuer" 2025, Grundtarif
  // (https://www.bmf-steuerrechner.de/ekst/eingabeformekst.xhtml, retrieved 2026-12-01, math/__fixtures__/bmf-points.2025.json).
  // A civil servant without social security, so the zvE is statutory amounts only and the range collapses to a point:
  // 45.000 − 1.230 (§ 9a Satz 1 Nr. 1 Buchst. a) − 200 donations (§ 10b) − 540 church tax paid (§ 10 Abs. 1 Nr. 4)
  // = 43.030 € → BMF 8.304 €, Soli 0 (Freigrenze 19.950 €, § 3 Abs. 3 SolZG).
  const CIVIL_SERVANT = { ...EMPLOYED, sozialversicherung: 0 }

  it('Berlin: 9 % of the BMF tax, credited against the 540 € withheld (BMF values)', () => {
    const estimate = taxEstimateEmployee({ ...CIVIL_SERVANT, churchTax: berlinEv })
    if (estimate.kind !== 'spanne' || estimate.churchTax?.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.taxableIncome).toEqual({ from: 43_030, to: 43_030 })
    expect(estimate.incomeTax).toEqual({ from: 8_304, to: 8_304 })
    // 8.304 × 9 % = 747,36 → 747 € (SenFin Berlin 16.01.2025, BStBl 2025 I S. 300; 3 % Kappung of 43.030 € = 1.290,90 € does not bite).
    expect(estimate.churchTax.due).toEqual({ from: 747, to: 747 })
    // 6.100 − 8.304 + (540 − 747) = −2.411 €.
    expect(estimate.result).toEqual({ from: -2_411, to: -2_411 })
  })

  it('Bayern: 8 %, no Kappung (BMF values)', () => {
    const estimate = taxEstimateEmployee({ ...CIVIL_SERVANT, churchTax: { ...berlinEv, state: 'BY', postalCode: '80331', membership: { kind: 'member', church: 'RK' } } })
    if (estimate.kind !== 'spanne' || estimate.churchTax?.kind !== 'spanne') throw new Error('expected a range')
    // 8.304 × 8 % = 664,32 → 664 € (Bayern 8 %, no Kappung: DKirchStO, Pastoralblatt Eichstätt 006/2024);
    // 6.100 − 8.304 + (540 − 664) = −2.328 €.
    expect(estimate.churchTax.due).toEqual({ from: 664, to: 664 })
    expect(estimate.result).toEqual({ from: -2_328, to: -2_328 })
  })

  it('§ 51a Abs. 2: with children the church tax is measured on the tax after the child allowances', () => {
    // The civil servant of the BMF values above: zvE 43.030 €, income tax 8.304 €.
    const twoKids = taxEstimateEmployee({ ...CIVIL_SERVANT, churchTax: { ...berlinEv, children: 2 } })
    if (twoKids.kind !== 'spanne' || twoKids.churchTax?.kind !== 'spanne') throw new Error('expected a range')
    // The income tax itself is unchanged (Kindergeld), only the church tax basis drops.
    expect(twoKids.incomeTax).toEqual({ from: 8_304, to: 8_304 })
    // § 32 Abs. 6 Satz 1 EStG 2025: 3.336 € + 1.464 € = 4.800 € per child and parent, 9.600 € with the other parent's share
    // (Satz 2, 3 or transfer, Satz 6). A single person has one or the other, so the basis is a range. By hand with
    // § 32a Abs. 1 Satz 2 Nr. 3 EStG 2025, (176,64 · z + 2.397) · z + 1.015,13, z = (zvE − 17.443) / 10.000:
    //   two whole allowances: 43.030 − 19.200 = 23.830 €, z = 0,6387 → (112,8200 + 2.397) · 0,6387 + 1.015,13 = 2.618,15 → 2.618 €;
    //     9 % = 235,62 → 235 € (whole euros as in the Berlin case above);
    //   two half allowances: 43.030 − 9.600 = 33.430 €, z = 1,5986 → (282,3767 + 2.397) · 1,5986 + 1.015,13 = 5.298,38 → 5.298 €;
    //     9 % = 476,82 → 476 €. The Kappung of 3 % of 43.030 € = 1.290,90 € does not bite.
    expect(twoKids.churchTax.due).toEqual({ from: 235, to: 476 })
    // 6.100 − 8.304 + (540 − 476) = −2.140 €; 6.100 − 8.304 + (540 − 235) = −1.899 €.
    expect(twoKids.result).toEqual({ from: -2_140, to: -1_899 })
  })
})

describe('taxEstimateCrossBorder with German wages of the same year (ADR-0079)', () => {
  it('adds the German wage, its social security and its wage tax', () => {
    const base = { year: 2024, wageEur: 21000, withholdingTaxEur: 940, retirementProvisionEur: 1400, otherProvisionEur: 280, healthInsuranceEur: 0, commuterAllowance: 2000, donations: 0 }
    const swissOnly = taxEstimateCrossBorder(base)
    const both = taxEstimateCrossBorder({ ...base, germanWage: { gross: 70000, wageTax: 15000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 14000 } })
    if (swissOnly.kind !== 'spanne' || both.kind !== 'spanne') throw new Error('expected ranges')
    expect(both.anrechnung).toBe(swissOnly.anrechnung + 15000)
    expect(both.taxableIncome.to).toBeGreaterThan(swissOnly.taxableIncome.to + 50000)
  })
})
