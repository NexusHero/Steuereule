import { describe, expect, it } from 'vitest'
import { incomeTax } from '../../math/tarif'
import { disposalGain, retainedProfitTax, withSpecialTariffs } from './special-tariffs'

const T = (z: number) => incomeTax(z, 2025)

describe('Betriebsveräußerung und -aufgabe (§ 16 EStG)', () => {
  it('gain is price less costs less the capital account; the 45.000 € allowance shrinks above 136.000 € (Abs. 4)', () => {
    expect(disposalGain({ priceEur: 200_000, costsEur: 5_000, capitalAccountEur: 95_000, allowance: true })).toEqual({ gainEur: 100_000, allowanceEur: 45_000, taxableGainEur: 55_000 })
    expect(disposalGain({ priceEur: 250_000, costsEur: 0, capitalAccountEur: 100_000, allowance: true })).toEqual({ gainEur: 150_000, allowanceEur: 31_000, taxableGainEur: 119_000 })
    expect(disposalGain({ priceEur: 300_000, costsEur: 0, capitalAccountEur: 100_000, allowance: true }).allowanceEur).toBe(0)
    expect(disposalGain({ priceEur: 30_000, costsEur: 0, capitalAccountEur: 10_000, allowance: true })).toEqual({ gainEur: 20_000, allowanceEur: 20_000, taxableGainEur: 0 })
    expect(disposalGain({ priceEur: 200_000, costsEur: 0, capitalAccountEur: 100_000, allowance: false }).allowanceEur).toBe(0)
  })
})

// Expected values: literal BMF Steuerrechner values ("Berechnung der Einkommensteuer" 2025,
// https://www.bmf-steuerrechner.de/ekst/eingabeformekst.xhtml, retrieved 2026-12-01, recorded in
// math/__fixtures__/bmf-points.2025.json and bmf-reference.2025.json), put together by hand as the norm
// prescribes. No expected value is computed with code from this repository.
describe('§ 34 EStG on the gain (BMF values 2025, hand calculation)', () => {
  it('Fünftelregelung: five times the tax on a fifth (Abs. 1 Satz 2)', () => {
    const tax = withSpecialTariffs(T, { extraordinary: { gainEur: 50_000, method: 'fuenftel' } })
    // verbleibendes zvE 80.000 − 50.000 = 30.000 → BMF 4.303 €; plus a fifth (10.000) = 40.000 → BMF 7.320 €.
    // 4.303 + 5 × (7.320 − 4.303) = 4.303 + 15.085 = 19.388 €; the full tariff on 80.000 € would be BMF 22.688 €.
    expect(tax(80_000)).toBe(19_388)
  })

  it('Fünftelregelung when the gain is the whole zvE: five times the tax on a fifth (Abs. 1 Satz 2 and 3)', () => {
    // 100.000 / 5 = 20.000 → BMF 1.639 €; × 5 = 8.195 €.
    expect(withSpecialTariffs(T, { extraordinary: { gainEur: 120_000, method: 'fuenftel' } })(100_000)).toBe(8_195)
    // 50.000 / 5 = 10.000 €, below the Grundfreibetrag 2025 of 12.096 € (§ 32a Abs. 1 Satz 2 Nr. 1 EStG): 0 €.
    expect(withSpecialTariffs(T, { extraordinary: { gainEur: 60_000, method: 'fuenftel' } })(50_000)).toBe(0)
  })

  it('without § 34 or § 34a the result is the tariff under the progression clause (§ 32b Abs. 2)', () => {
    // BMF Grundtarif tax on 69.000 + 8.000 = 77.000 € = 21.428 €; 69.000 × 21.428 / 77.000 = 19.201,71 → 19.201 €.
    expect(withSpecialTariffs(T, undefined, 8_000)(69_000)).toBe(19_201)
  })

  it('ermäßigter Steuersatz: 56 % of the average rate on the gain, at least 14 % (Abs. 3 Satz 2)', () => {
    const tax = withSpecialTariffs(T, { extraordinary: { gainEur: 100_000, method: 'ermaessigt' } })
    // Average rate on the whole zvE: BMF 52.088 € / 150.000 € = 34,7253 %; 56 % of it = 19,4462 % > 14 %.
    // 100.000 × 19,4462 % = 19.446 € (rounded down, § 32a Abs. 1 Satz 6); rest 50.000 € → BMF 10.691 €.
    // 10.691 + 19.446 = 30.137 €.
    expect(tax(150_000)).toBe(30_137)
    const small = withSpecialTariffs(T, { extraordinary: { gainEur: 20_000, method: 'ermaessigt' } })
    // BMF 2.927 € / 25.000 € = 11,708 %; 56 % = 6,556 % < 14 %, so 14 % holds: 20.000 × 14 % = 2.800 €.
    // The rest of 5.000 € is below the Grundfreibetrag: 0 €. Total 2.800 €.
    expect(small(25_000)).toBe(2_800)
  })
})

// The worked examples of the official Einkommensteuer-Handbuch 2024, H 34.2 "Berechnungsbeispiele"
// (https://esth.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/IV-Tarif-31-34b/Paragraf-34/inhalt.html,
// retrieved 2026-12-01). The examples name the tariff amounts they use but not their tariff year, so the
// tariff here is exactly the table of the example: a value the example does not print is an error, never a guess.
function exampleTariff(name: string, values: Readonly<Record<number, number>>): (z: number) => number {
  return (z: number) => {
    const v = values[z]
    if (v === undefined) throw new Error(`${name}: the example prints no tax for ${z} €`)
    return v
  }
}

describe('§ 34 EStG against the EStH 2024 worked examples (H 34.2)', () => {
  it('Beispiel 1: Fünftelregelung, tarifliche Einkommensteuer 11.988 €', () => {
    const T1 = exampleTariff('H 34.2 Beispiel 1', { 47_150: 5_288, 52_150: 6_628 })
    // zvE 72.150 €, Entschädigung (§ 34 Abs. 2 Nr. 2) 25.000 €.
    expect(withSpecialTariffs(T1, { extraordinary: { gainEur: 25_000, method: 'fuenftel' } })(72_150)).toBe(11_988)
  })

  it('Beispiel 2: negative verbleibendes zvE, the whole zvE is favoured, 12.830 €', () => {
    // § 32a Abs. 1 Satz 2 Nr. 1: no tax on 0 €.
    const T2 = exampleTariff('H 34.2 Beispiel 2', { 0: 0, 36_430: 2_566 })
    // zvE 182.150 €, Veräußerungsgewinn (§ 16) 225.000 €: the fifth of 182.150 € is 36.430 € → 2.566 €, × 5.
    expect(withSpecialTariffs(T2, { extraordinary: { gainEur: 225_000, method: 'fuenftel' } })(182_150)).toBe(12_830)
  })

  it('Beispiel 3: Fünftelregelung with the Progressionsvorbehalt (Arbeitslosengeld 20.000 €), 31.679 €', () => {
    const G3 = exampleTariff('H 34.2 Beispiel 3 (Grundtarif)', { 86_800: 25_819, 92_800: 28_339 })
    // zvE 96.800 €, Entschädigung 30.000 €: 66.800 € at 29,7453 % = 19.869 €; 72.800 € at 30,5377 % = 22.231 €.
    expect(withSpecialTariffs(G3, { extraordinary: { gainEur: 30_000, method: 'fuenftel' } }, 20_000)(96_800)).toBe(31_679)
  })

  // zvE 15.000 €, Entschädigung 30.000 €: the verbleibendes zvE is −15.000 €, so the whole zvE is favoured and taxed
  // as five times the tax on a fifth (§ 34 Abs. 1 Satz 3). The Arbeitslosengeld of 40.000 € counts for the rate only
  // as far as it exceeds the negative verbleibendes zvE (BFH 11.12.2012, IX R 23/11, BStBl II 2013 S. 370):
  // 40.000 − 15.000 = 25.000 €. Rate on 3.000 + 25.000 = 28.000 € → 3.845 € = 13,7321 %; on 3.000 € 411 €; × 5 = 2.055 €.
  it('Beispiel 4: negative verbleibendes zvE with the Progressionsvorbehalt, 2.055 €', () => {
    const G4 = exampleTariff('H 34.2 Beispiel 4 (Grundtarif)', { 28_000: 3_845 })
    expect(withSpecialTariffs(G4, { extraordinary: { gainEur: 30_000, method: 'fuenftel' } }, 40_000)(15_000)).toBe(2_055)
  })

  it('Beispiel 4 with benefits below the negative verbleibendes zvE: none count for the rate (BMF values 2025)', () => {
    // As Beispiel 4, Arbeitslosengeld 10.000 €: 10.000 − 15.000 < 0, so no benefits count. 5 × the tax on 3.000 €,
    // which is below the Grundfreibetrag 2025 of 12.096 € (§ 32a Abs. 1 Satz 2 Nr. 1 EStG): 0 €.
    expect(withSpecialTariffs(T, { extraordinary: { gainEur: 30_000, method: 'fuenftel' } }, 10_000)(15_000)).toBe(0)
  })

  it('Beispiel 5: § 34 Abs. 1 and Abs. 3 together, tarifliche Einkommensteuer 51.780 € (Splittingtarif)', () => {
    const S5 = exampleTariff('H 34.2 Beispiel 5 (Splittingtarif)', { 50_300: 6_126, 70_300: 11_874, 125_300: 31_414, 145_300: 39_752 })
    // zvE 225.300 €: Veräußerungsgewinn after the § 16 Abs. 4 allowance 75.000 € at the reduced rate,
    // Vergütung für mehrjährige Tätigkeit 100.000 € by fifths. Nr. 1: 5 × (23.364 − 16.655) = 33.545 €;
    // Nr. 2: 56 % of (31.414 + 33.545) / 225.300 on 75.000 € = 12.109 €; Nr. 3: 6.126 + 33.545 + 12.109.
    expect(withSpecialTariffs(S5, { extraordinary: { gainEur: 75_000, method: 'ermaessigt', fifthGainEur: 100_000 } })(225_300)).toBe(51_780)
  })
})

describe('Thesaurierung (§ 34a EStG)', () => {
  it('the retained profit at 28,25 % instead of the tariff, the rest by the tariff (Abs. 1)', () => {
    const r = retainedProfitTax({ year: 2025, profitEur: 300_000, withdrawalsEur: 100_000, depositsEur: 0, tradeTaxEur: 20_000, requestedEur: 150_000, carriedForwardEur: 0 })
    // Nicht entnommen: 300.000 − (100.000 − 44.705,63 deemed paid for the § 34a tax and Soli, Abs. 2 Satz 3) + 20.000; requested 150.000.
    expect(r).toMatchObject({ nonWithdrawnEur: 264_705.63, favouredEur: 150_000, rate: 0.2825, taxEur: 42_375, recaptureEur: 0 })
    // Next year's nachversteuerungspflichtiger Betrag: 150.000 − 42.375 − Soli 2.330,62.
    expect(r.nextCarriedForwardEur).toBe(105_294.38)
    const tax = withSpecialTariffs(T, { retained: r })
    // The rest of 400.000 − 150.000 = 250.000 € by the tariff: BMF 2025 94.088 €, plus 42.375 € = 136.463 €.
    expect(tax(400_000)).toBe(136_463)
  })

  it('withdrawals above the profit recapture 25 % of the excess, up to the amount carried (Abs. 4)', () => {
    const r = retainedProfitTax({ year: 2025, profitEur: 50_000, withdrawalsEur: 90_000, depositsEur: 0, tradeTaxEur: 0, requestedEur: 0, carriedForwardEur: 30_000 })
    expect(r).toMatchObject({ favouredEur: 0, recaptureBaseEur: 30_000, recaptureEur: 7_500, nextCarriedForwardEur: 0 })
  })

  it('adds the Gewerbesteuer back only from VZ 2024; before, the profit after it is what is not withdrawn (verified)', () => {
    const base = { profitEur: 300_000, withdrawalsEur: 100_000, depositsEur: 0, tradeTaxEur: 20_000, requestedEur: 1_000_000, carriedForwardEur: 0 }
    expect(retainedProfitTax({ ...base, year: 2023 }).nonWithdrawnEur).toBe(200_000)
    // 2024: also the withdrawals deemed paid for the § 34a tax of the 300.000 € favoured (89.411,25 €) stay out.
    expect(retainedProfitTax({ ...base, year: 2024 }).nonWithdrawnEur).toBe(309_411.25)
  })

  it('counts withdrawals first as paying this year’s § 34a tax and Soli, from VZ 2024 only (Abs. 2 Satz 3, statute read)', () => {
    const base = { profitEur: 100_000, withdrawalsEur: 60_000, depositsEur: 0, tradeTaxEur: 0, requestedEur: 40_000, carriedForwardEur: 0 }
    // 2024: 40.000 × 28,25 % × 1,055 = 11.921,50 € of the withdrawals are deemed paid for the tax.
    expect(retainedProfitTax({ ...base, year: 2024 }).nonWithdrawnEur).toBe(51_921.5)
    expect(retainedProfitTax({ ...base, year: 2023 }).nonWithdrawnEur).toBe(40_000)
    // Never more than was withdrawn; the § 34a tax of earlier years paid this year comes on top.
    expect(retainedProfitTax({ ...base, year: 2024, withdrawalsEur: 5_000 }).nonWithdrawnEur).toBe(100_000)
    expect(retainedProfitTax({ ...base, year: 2024, withdrawalsForRetainedTaxEur: 3_000 }).nonWithdrawnEur).toBe(54_921.5)
  })

  it('recaptures the whole carried amount in the year the business is sold or given up (Abs. 6 Nr. 1, statute read)', () => {
    const r = retainedProfitTax({ year: 2025, profitEur: 50_000, withdrawalsEur: 10_000, depositsEur: 0, tradeTaxEur: 0, requestedEur: 0, carriedForwardEur: 80_000, disposal: true })
    expect(r).toMatchObject({ recaptureBaseEur: 80_000, recaptureEur: 20_000, nextCarriedForwardEur: 0 })
    expect(retainedProfitTax({ year: 2025, profitEur: 50_000, withdrawalsEur: 10_000, depositsEur: 0, tradeTaxEur: 0, requestedEur: 0, carriedForwardEur: 80_000 }).recaptureEur).toBe(0)
  })

  it('the rate falls from 2028 (27 %, 26 % from 2030, 25 % from 2032)', () => {
    expect(retainedProfitTax({ year: 2028, profitEur: 1, withdrawalsEur: 0, depositsEur: 0, tradeTaxEur: 0, requestedEur: 1, carriedForwardEur: 0 }).rate).toBe(0.27)
  })
})
