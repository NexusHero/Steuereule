import { exactRappenFromText } from '@steuereule/core'
import { asCents } from '@steuereule/core'
import { wageFactsCents } from '../src/year-history/person-facts.js'
import { describe, expect, it } from 'vitest'
import { annexNGreAmounts, annualAverageRate } from '@steuereule/core'
import { EMPTY_N_GRE, type CrossBorderSalaryStatementRecord } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import { exchangeRateFromRecord, nGreInputFromRecord } from '../src/ch-salary-certificate/salary-certificate-data.js'

const fields = Object.fromEntries(
  [
    'lohn', 'gehaltsnebenleistungen', 'unregelmaessige-leistungen', 'kapitalleistungen', 'beteiligungsrechte', 'sitzungsgelder',
    'andere-leistungen', 'bruttolohn-total', 'ahv-beitraege', 'berufliche-vorsorge', 'nettolohn', 'quellensteuer', 'spesen',
    'weitere-nebenleistungen',
  ].map((id) => [id, null]),
) as CrossBorderSalaryStatementRecord['fields']

const RECORD: CrossBorderSalaryStatementRecord = {
  userId: 'u1',
  taxYear: 2025,
  fields: { ...fields, 'bruttolohn-total': exactRappenFromText('100000'), 'ahv-beitraege': exactRappenFromText('6600'), 'berufliche-vorsorge': exactRappenFromText('7186'), quellensteuer: exactRappenFromText('4500') },
  bemerkungen: null,
  saeule3aChf: null,
  krankenkasseChf: null,
  exchangeRateMonth: '2025',
  exchangeRateValue: 1.065,
  exchangeRateMode: 'jahresdurchschnitt',
  exchangeRateReceiptId: null,
  nGre: {
    ...EMPTY_N_GRE,
    familienzulagenChf: exactRappenFromText('2400'),
    familienzulagenImBruttolohn: true,
    krankentaggeldChf: exactRappenFromText('0'),
    pkArbeitnehmerChf: exactRappenFromText('2892'),
    pkArbeitgeberChf: exactRappenFromText('2892'),
    pkArbeitgeberGesamtChf: exactRappenFromText('7186'),
    steuerfreiesKrankentaggeldChf: exactRappenFromText('3853'),
    taggeldQuelle: 'eigenerAnspruch',
    nbuvArbeitgeberProzent: '100',
    nbuvArbeitgeberChf: exactRappenFromText('540'),
  },
}

describe('salary certificate record → core inputs', () => {
  it('keeps the Swiss wage out of history until a positive allowance is assigned', () => {
    const nGre = { ...RECORD.nGre, familienzulagenImBruttolohn: null }
    expect(wageFactsCents(null, { ...RECORD, nGre })).toBeNull()
    const paidSeparately = { ...nGre, familienzulagenImBruttolohn: false }
    const noAllowance = { ...nGre, familienzulagenChf: exactRappenFromText('0') }
    const separate = wageFactsCents(null, { ...RECORD, nGre: paidSeparately })
    expect(separate).not.toBeNull()
    expect(separate).toEqual(wageFactsCents(null, { ...RECORD, nGre: noAllowance }))
    expect(separate).not.toEqual(wageFactsCents(null, RECORD))
  })

  it('reads the Jahresdurchschnittskurs back with its mode', () => {
    expect(exchangeRateFromRecord(RECORD)).toEqual(annualAverageRate('2025', 1.065))
  })

  it('feeds the daily accident benefit (UVG/SUVA) to the Anlage N-Gre; absent when not recorded', () => {
    const rate = annualAverageRate('2025', 1.065)
    expect(nGreInputFromRecord(RECORD, rate).steuerfreiesUnfalltaggeldChf).toBeUndefined()
    const withAccident = { ...RECORD, nGre: { ...RECORD.nGre, steuerfreiesUnfalltaggeldChf: exactRappenFromText('2250') } }
    expect(nGreInputFromRecord(withAccident, rate).steuerfreiesUnfalltaggeldChf).toBe(2250)
  })

  it('feeds Ziffer 10 as the employee total and the stored N-Gre facts to the Anlage N-Gre', () => {
    const input = nGreInputFromRecord(RECORD, annualAverageRate('2025', 1.065))
    expect(input).toMatchObject({ pkArbeitnehmerGesamtChf: 7186, pkArbeitgeberGesamtChf: 7186, steuerfreiesKrankentaggeldChf: 3853, rate: 1.065 })
    const { chf, pension } = annexNGreAmounts(input)
    // 100000 − 2400 − 3853 + 540 + (7186 − 2892) = 98581
    expect(chf).toMatchObject({ z9: 3853, z20: 4294, z23: 98581, z84: 2892, z87: 2892 })
    expect(pension.employee).toEqual({ mandatoryChf: 2892, overMandatoryChf: 4294 })
  })
})

describe('daily benefit source → the deduction', () => {
  const rate = annualAverageRate('2025', 1.065)
  const withSource = (taggeldQuelle: string) => ({ ...RECORD, nGre: { ...RECORD.nGre, taggeldQuelle } })

  it('deducts nothing when the employer continued the wage, although an amount is stored', () => {
    const { chf } = annexNGreAmounts(nGreInputFromRecord(withSource('lohnfortzahlung'), rate))
    expect(chf).toMatchObject({ z9: 0, z23: 98581 + 3853 })
  })

  it('does not infer an individual entitlement from the name of the payer', () => {
    expect(annexNGreAmounts(nGreInputFromRecord(withSource('krankentaggeldversicherung'), rate)).chf.z9).toBe(0)
  })
})

it('adds German and Swiss wages for the same person once and keeps the German cents', () => {
  const de = { userId: 'u1', taxYear: 2025, bruttoarbeitslohn: asCents(2000000), lohnsteuer: asCents(120001), sozialversicherung: asCents(300000), solidaritaetszuschlag: asCents(9) }
  const swiss = wageFactsCents(null, RECORD)!
  expect(wageFactsCents(de, RECORD)).toEqual({
    source: 'lohn_de_ch', exchangeRate: { rate: 1.065, period: '2025' },
    gross: swiss.gross + 2000000, wageTax: swiss.wageTax + 120001, socialSecurity: swiss.socialSecurity + 300000,
    churchTax: 0, solidaritaetszuschlag: 9,
  })
  expect(wageFactsCents(de, { ...RECORD, fields })).toEqual(wageFactsCents(de, null))
  expect(wageFactsCents(de, { ...RECORD, exchangeRateValue: null })).toEqual(wageFactsCents(de, null))
})
