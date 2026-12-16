import { asCents, centsFromEuro } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { batteryDeductionCents, companyCarUse, listPriceFactor } from './company-car'

const PETROL = {
  year: 2025,
  listPriceGrossEur: centsFromEuro(45_990),
  acquired: '2023-04-01',
  drive: 'verbrenner',
  businessShareOver50: true,
  monthsInBusiness: 12,
  method: 'pauschal',
  totalCostsEur: centsFromEuro(14_000),
} as const

describe('the fraction of the list price (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 2–5 EStG)', () => {
  it('takes a quarter for an electric car up to the cap of its acquisition date, half above it', () => {
    expect(listPriceFactor({ drive: 'elektro', acquired: '2023-12-31', listPriceGrossEur: centsFromEuro(60_000) })).toBe(0.25)
    expect(listPriceFactor({ drive: 'elektro', acquired: '2023-12-31', listPriceGrossEur: centsFromEuro(60_001) })).toBe(0.5)
    expect(listPriceFactor({ drive: 'elektro', acquired: '2025-06-30', listPriceGrossEur: centsFromEuro(70_000) })).toBe(0.25)
    expect(listPriceFactor({ drive: 'elektro', acquired: '2025-07-01', listPriceGrossEur: centsFromEuro(99_000) })).toBe(0.25)
    expect(listPriceFactor({ drive: 'elektro', acquired: '2018-12-31', listPriceGrossEur: centsFromEuro(40_000) })).toBe(1)
  })

  it('takes half for a hybrid that meets the CO₂ or range rule of its acquisition date', () => {
    expect(listPriceFactor({ drive: 'hybrid', acquired: '2021-06-01', listPriceGrossEur: centsFromEuro(50_000), electricRangeKm: 45 })).toBe(0.5)
    expect(listPriceFactor({ drive: 'hybrid', acquired: '2023-06-01', listPriceGrossEur: centsFromEuro(50_000), electricRangeKm: 55 })).toBe(1)
    expect(listPriceFactor({ drive: 'hybrid', acquired: '2023-06-01', listPriceGrossEur: centsFromEuro(50_000), co2GPerKm: 40 })).toBe(0.5)
    expect(listPriceFactor({ drive: 'hybrid', acquired: '2025-02-01', listPriceGrossEur: centsFromEuro(50_000), electricRangeKm: 79 })).toBe(1)
    expect(listPriceFactor({ drive: 'hybrid', acquired: '2025-02-01', listPriceGrossEur: centsFromEuro(50_000), electricRangeKm: 80 })).toBe(0.5)
  })
})

describe('the battery deduction (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG, statute read)', () => {
  it('cuts the list price of a car bought before 2023 that takes no fraction: 500 €/kWh up to 2013, 50 € less a year, capped', () => {
    expect(batteryDeductionCents({ drive: 'elektro', acquired: '2013-05-01', listPriceGrossEur: centsFromEuro(40_000), batteryKwh: 16 })).toBe(centsFromEuro(8_000))
    expect(batteryDeductionCents({ drive: 'elektro', acquired: '2013-05-01', listPriceGrossEur: centsFromEuro(40_000), batteryKwh: 30 })).toBe(centsFromEuro(10_000))
    // 2018: 250 €/kWh, at most 7.500 €.
    expect(batteryDeductionCents({ drive: 'elektro', acquired: '2018-06-01', listPriceGrossEur: centsFromEuro(40_000), batteryKwh: 40 })).toBe(centsFromEuro(7_500))
    // 2022: a hybrid below the range rule, 50 €/kWh, at most 5.500 €.
    expect(batteryDeductionCents({ drive: 'hybrid', acquired: '2022-03-01', listPriceGrossEur: centsFromEuro(50_000), batteryKwh: 12, electricRangeKm: 50 })).toBe(centsFromEuro(600))
  })

  it('takes nothing from a car with a fraction, a combustion car or one bought from 2023', () => {
    expect(batteryDeductionCents({ drive: 'elektro', acquired: '2020-01-01', listPriceGrossEur: centsFromEuro(40_000), batteryKwh: 50 })).toBe(centsFromEuro(0))
    expect(batteryDeductionCents({ drive: 'verbrenner', acquired: '2015-01-01', listPriceGrossEur: centsFromEuro(40_000), batteryKwh: 50 })).toBe(centsFromEuro(0))
    expect(batteryDeductionCents({ drive: 'hybrid', acquired: '2023-03-01', listPriceGrossEur: centsFromEuro(50_000), batteryKwh: 12, electricRangeKm: 50 })).toBe(centsFromEuro(0))
  })

  it('takes the 1 % of the cut list price, rounded down to 100 €, and the VAT of the full one', () => {
    const r = companyCarUse({ ...PETROL, drive: 'elektro', acquired: '2016-02-01', listPriceGrossEur: centsFromEuro(36_250), batteryKwh: 24, totalCostsEur: undefined })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    // 2016: 350 €/kWh × 24 = 8.400 €; 36.250 − 8.400 = 27.850 → 27.800 €.
    expect(r.assessedListPriceEur).toBe(centsFromEuro(27_800))
    expect(r.privateUseEur).toBe(centsFromEuro(3_336))
    expect(r.vat!.baseEur + r.vat!.freeOfVatEur).toBe(centsFromEuro(4_344))
  })

  it('rounds the cut list price down to full 100 € in exact cents (BMF 05.11.2021 Rn. 12)', () => {
    // 2022 hybrid below the range rule: 50 €/kWh × 5,7584 kWh = 287,92 €; 16.387,92 − 287,92 = 16.100 €. As euro floats the
    // difference is 16.099,999999999998 and was rounded to 16.000 €.
    const r = companyCarUse({ ...PETROL, drive: 'hybrid', acquired: '2022-03-01', electricRangeKm: 50, listPriceGrossEur: centsFromEuro(16_387.92), batteryKwh: 5.7584, totalCostsEur: undefined })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.assessedListPriceEur).toBe(centsFromEuro(16_100))
    expect(r.privateUseEur).toBe(centsFromEuro(1_932))
  })
})

describe('private use of a business car (1 %-Regel, Fahrtenbuch, Kostendeckelung)', () => {
  it('1 % of the list price rounded down to 100 € a month, the VAT on 80 % of the full value (Abschn. 15.23 Abs. 5 UStAE)', () => {
    const r = companyCarUse(PETROL)
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.assessedListPriceEur).toBe(centsFromEuro(45_900))
    expect(r.privateUseEur).toBe(centsFromEuro(5_508))
    expect(r.vat).toEqual({ baseEur: centsFromEuro(4_406.4), vatEur: centsFromEuro(837.22), freeOfVatEur: centsFromEuro(1_101.6) })
    expect(r.capped).toBe(false)
  })

  it('an electric car: a quarter for the income tax, the full list price for the VAT', () => {
    const r = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000) })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.assessedListPriceEur).toBe(centsFromEuro(13_000))
    expect(r.privateUseEur).toBe(centsFromEuro(1_560))
    expect(r.vat?.baseEur).toBe(centsFromEuro(4_992))
  })

  it('home to business: 0,03 % per km and month less the Entfernungspauschale is not deductible (§ 4 Abs. 5 Satz 1 Nr. 6 EStG)', () => {
    const r = companyCarUse({ ...PETROL, commute: { distanceKm: 15, days: 200 } })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    // 45.900 × 0,03 % × 15 km × 12 = 2.478,60 €; Pauschale 2025: 200 × 15 × 0,30 = 900 €.
    expect(r.commute).toEqual({ valueEur: centsFromEuro(2_478.6), allowanceEur: centsFromEuro(900), nonDeductibleEur: centsFromEuro(1_578.6) })
  })

  it('caps the use and the non-deductible commute at the car’s total costs', () => {
    const r = companyCarUse({ ...PETROL, totalCostsEur: centsFromEuro(5_000), commute: { distanceKm: 15, days: 200 } })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.capped).toBe(true)
    expect(r.privateUseEur + r.commute!.nonDeductibleEur).toBe(centsFromEuro(5_000))
  })

  it('under the Kostendeckelung the VAT base of an electric car stays within the total costs (review)', () => {
    const r = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000), totalCostsEur: centsFromEuro(1_000) })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.capped).toBe(true)
    expect(r.vat!.baseEur + r.vat!.freeOfVatEur).toBeLessThanOrEqual(centsFromEuro(1_000))
  })

  it('compares an electric car with its total costs, the AfA in them at a quarter (BMF 05.11.2021 Rn. 13, read)', () => {
    // 1 % of 13.000 € × 12 = 1.560 €; total costs 5.000 € of which 4.000 € AfA count 5.000 − 4.000 × 3/4 = 2.000 €: no cap.
    const free = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000), totalCostsEur: centsFromEuro(5_000), depreciationEur: centsFromEuro(4_000) })
    if (free.kind !== 'berechnet') throw new Error(free.kind)
    expect(free.capped).toBe(false)
    expect(free.privateUseEur).toBe(centsFromEuro(1_560))
    // Total costs 2.000 € of which 1.600 € AfA count 800 €: the cap takes 800 €, not 1.560 €.
    const capped = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000), totalCostsEur: centsFromEuro(2_000), depreciationEur: centsFromEuro(1_600) })
    if (capped.kind !== 'berechnet') throw new Error(capped.kind)
    expect(capped.capped).toBe(true)
    expect(capped.privateUseEur).toBe(centsFromEuro(800))
    // The VAT compares the full value with the unreduced costs: 2.000 €.
    expect(capped.vat!.baseEur + capped.vat!.freeOfVatEur).toBe(centsFromEuro(2_000))
  })

  it('by logbook counts the leasing of an electric car at its fraction too (Satz 3 Nr. 2–5)', () => {
    const r = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000), method: 'fahrtenbuch', totalCostsEur: centsFromEuro(10_000), leasingEur: centsFromEuro(8_000), privateShare: 0.25 })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    // 10.000 − 8.000 × 3/4 = 4.000 € × 25 %.
    expect(r.privateUseEur).toBe(centsFromEuro(1_000))
  })

  it('refuses the 1 % rule at business use of 50 % or less: a logbook or an estimate is needed', () => {
    expect(companyCarUse({ ...PETROL, businessShareOver50: false })).toEqual({ kind: 'nicht_zulaessig', reason: 'betriebliche_nutzung_bis_50' })
  })

  it('by logbook: the private share of the costs, the AfA of an electric car at a quarter', () => {
    const r = companyCarUse({ ...PETROL, drive: 'elektro', listPriceGrossEur: centsFromEuro(52_000), method: 'fahrtenbuch', totalCostsEur: centsFromEuro(12_000), depreciationEur: centsFromEuro(8_000), privateShare: 0.2, costsWithInputVatEur: centsFromEuro(3_000) })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    // 12.000 − 8.000 × 3/4 = 6.000 € × 20 %.
    expect(r.privateUseEur).toBe(centsFromEuro(1_200))
    expect(r.vat?.baseEur).toBe(centsFromEuro(600))
  })

  it('by logbook the trips home–business cost their share of the kilometres', () => {
    const r = companyCarUse({ ...PETROL, method: 'fahrtenbuch', totalCostsEur: centsFromEuro(10_000), privateShare: 0.1, totalKm: 20_000, commute: { distanceKm: 10, days: 100 } })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    // 0,50 €/km × 2.000 km = 1.000 €; Pauschale 100 × 10 × 0,30 = 300 €.
    expect(r.commute).toEqual({ valueEur: centsFromEuro(1_000), allowanceEur: centsFromEuro(300), nonDeductibleEur: centsFromEuro(700) })
  })

  it('pro rata for the months the car was in the business', () => {
    const r = companyCarUse({ ...PETROL, monthsInBusiness: 4 })
    if (r.kind !== 'berechnet') throw new Error(r.kind)
    expect(r.privateUseEur).toBe(centsFromEuro(1_836))
  })
})

describe('company car amounts retain the final cent', () => {
  it('uses the kilometre fraction before rounding the withdrawal, VAT base or VAT', () => {
    const input = {
      ...PETROL, method: 'fahrtenbuch' as const, privateKm: 1234, totalKm: 31234,
      totalCostsEur: asCents(1234567), costsWithInputVatEur: asCents(900000),
    }
    expect(companyCarUse(input)).toMatchObject({ kind: 'berechnet', privateUseEur: 48776, vat: { baseEur: 35557, vatEur: 6756 } })
    expect(companyCarUse({ ...input, privateKm: 0 })).toMatchObject({ privateUseEur: 0 })
    expect(companyCarUse({ ...input, privateKm: 31234 })).toMatchObject({ privateUseEur: 1234567 })
    for (const invalid of [{ totalKm: 0 }, { privateKm: 31235 }, { privateKm: -1 }, { privateKm: 0.1 }, { privateShare: 0.04 }]) {
      expect(companyCarUse({ ...input, ...invalid })).toMatchObject({ kind: 'offen', missing: ['privatanteil'] })
    }
  })

  it('computes VAT on the very cent base posted to the journal', () => {
    const input = {
      ...PETROL, method: 'fahrtenbuch' as const, privateKm: 10000, totalKm: 20000,
      totalCostsEur: asCents(246801), costsWithInputVatEur: asCents(20005),
    }
    expect(companyCarUse(input)).toMatchObject({ privateUseEur: 123401, vat: { baseEur: 10003, vatEur: 1901 } })
  })

  it('uses the exact half-cent on logbook costs and only rounds at the end of the share', () => {
    const input = { ...PETROL, method: 'fahrtenbuch' as const, privateShare: 0.5, totalCostsEur: asCents(246801) }
    expect(companyCarUse(input)).toMatchObject({ privateUseEur: 123401 })
    // 10 cents less 3/4 of 2 cents = 8.5 cents. Half is 4.25, not 4.5.
    expect(companyCarUse({ ...input, drive: 'elektro', totalCostsEur: asCents(10), depreciationEur: asCents(2) }))
      .toMatchObject({ privateUseEur: 4 })
  })

  it('treats a cent above the electric cap as above, even though the assessment rounds down', () => {
    const facts = { ...PETROL, drive: 'elektro' as const, acquired: '2025-06-30' }
    expect(companyCarUse({ ...facts, listPriceGrossEur: asCents(7000000) })).toMatchObject({ factor: 0.25, assessedListPriceEur: 1750000 })
    expect(companyCarUse({ ...facts, listPriceGrossEur: asCents(7000001) })).toMatchObject({ factor: 0.5, assessedListPriceEur: 3500000 })
  })
})
