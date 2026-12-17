import { asCents, centsFromEuro } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { churchKennzahl, federalStateOfAgs, minijobCharges, minijobLimitEur, payrollEntryLines, wageTaxFilingPeriod, wageTaxReturn } from './payroll'

describe('Minijob (gewerblich): limits and employer charges', () => {
  it('knows the monthly limit per year, 2022 with the change on 1 October', () => {
    expect(minijobLimitEur(2022, 9)).toBe(450)
    expect(minijobLimitEur(2022, 10)).toBe(520)
    expect([2023, 2024, 2025, 2026].map((y) => minijobLimitEur(y, 1))).toEqual([520, 538, 556, 603])
  })

  it('2026: 13 % KV, 15 % RV, 2 % Pauschsteuer, U1 0,8 %, U2 0,22 %, Insolvenzgeld 0,15 %; the Minijobber pays 3,6 % RV', () => {
    const r = minijobCharges({ year: 2026, month: 3, grossEur: centsFromEuro(600), statutoryHealthInsured: true, rvExempt: false })
    expect(r).toEqual({
      overLimit: false,
      employer: { kvEur: centsFromEuro(78), rvEur: centsFromEuro(90), taxEur: centsFromEuro(12), u1Eur: centsFromEuro(4.8), u2Eur: centsFromEuro(1.32), insolvencyEur: centsFromEuro(0.9) },
      employerTotalEur: centsFromEuro(187.02),
      employeeRvEur: centsFromEuro(21.6),
      netPayEur: centsFromEuro(578.4),
    })
  })

  it('measures the Minijobber’s RV share on at least 175 € (§ 163 Abs. 8 SGB VI)', () => {
    // 100 €: 18,6 % of 175 € = 32,55 € less the employer's 15 € = 17,55 €.
    expect(minijobCharges({ year: 2025, month: 1, grossEur: centsFromEuro(100), statutoryHealthInsured: true, rvExempt: false }).employeeRvEur).toBe(1755)
  })

  it.each([[2870, 431, 2824], [17517, 2628, 630], [31050, 4658, 1117], [15000, 2250, 1005], [2500, 375, 2880]])(
    'splits the rounded pension contribution on %i cents', (gross, employer, employee) => {
      const result = minijobCharges({ year: 2025, month: 1, grossEur: asCents(gross), statutoryHealthInsured: true, rvExempt: false })
      expect(result.employer.rvEur).toBe(employer)
      expect(result.employeeRvEur).toBe(employee)
      expect(result.netPayEur).toBe(Math.max(0, gross - employee))
    },
  )

  it('preserves the full pension contribution at all gross pay amounts through 700 euros', () => {
    for (let gross = 1; gross <= 70_000; gross++) {
      const result = minijobCharges({ year: 2025, month: 1, grossEur: asCents(gross), statutoryHealthInsured: true, rvExempt: false })
      const expected = Math.floor((Math.max(17_500, gross) * 186 + 500) / 1000)
      if (result.employeeRvEur + result.employer.rvEur !== expected) throw new Error('RV at ' + gross + ' cents')
    }
  })

  it('no U1 for an employer with more than 30 employees (§ 1 Abs. 1 AAG)', () => {
    expect(minijobCharges({ year: 2026, month: 3, grossEur: centsFromEuro(600), statutoryHealthInsured: true, rvExempt: false, u1Applies: false }).employer.u1Eur).toBe(0)
  })

  it('no KV for a privately insured Minijobber, no own RV share when exempt; above the limit it is no Minijob', () => {
    const r = minijobCharges({ year: 2025, month: 6, grossEur: centsFromEuro(500), statutoryHealthInsured: false, rvExempt: true })
    expect(r.employer.kvEur).toBe(0)
    expect(r.employeeRvEur).toBe(0)
    expect(r.netPayEur).toBe(50000)
    expect(minijobCharges({ year: 2025, month: 6, grossEur: centsFromEuro(557), statutoryHealthInsured: true, rvExempt: false }).overLimit).toBe(true)
  })
})

describe('Lohnsteuer-Anmeldung (§ 41a EStG)', () => {
  it('changes the filing period at the first cent above either threshold', () => {
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: asCents(500001) })).toBe('monat')
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: asCents(108001) })).toBe('quartal')
  })

  it('monthly above 5.000 € of last year’s wage tax, quarterly above 1.080 €, else yearly; a part year annualised', () => {
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(5_001) })).toBe('monat')
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(5_000) })).toBe('quartal')
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(1_080) })).toBe('jahr')
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(1_000), priorYearMonthsActive: 2 })).toBe('monat')
  })

  it('a Betriebsstätte opened this year takes its first full month × 12 (§ 41a Abs. 2 Satz 4, statute read)', () => {
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(0), newEstablishment: { firstFullMonthWageTaxEur: centsFromEuro(420) } })).toBe('monat')
    expect(wageTaxFilingPeriod({ priorYearWageTaxEur: centsFromEuro(0), newEstablishment: { firstFullMonthWageTaxEur: centsFromEuro(90) } })).toBe('jahr')
  })

  it('fills the pauschale Lohnsteuer (41, 44), Verbleiben (48) and the pauschale Kirchensteuer (47), Vordruck 2026', () => {
    const r = wageTaxReturn([{ kind: 'regulaer', employee: 'A', wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), church: null, flatWageTaxEur: centsFromEuro(50), flat37bTaxEur: centsFromEuro(20), flatChurchTaxEur: centsFromEuro(3.5) }])
    expect(r).toEqual({ '86': 1, '42': centsFromEuro(300), '41': centsFromEuro(50), '44': centsFromEuro(20), '48': centsFromEuro(370), '47': centsFromEuro(3.5), '83': centsFromEuro(373.5) })
  })

  it('takes the BAV-Förderbetrag off the wage tax (Kz 45) and counts its employees (Kz 90), § 100 EStG read', () => {
    const r = wageTaxReturn([
      { kind: 'regulaer', employee: 'A', wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), church: null, bavSupportEur: centsFromEuro(24) },
      { kind: 'regulaer', employee: 'B', wageTaxEur: centsFromEuro(200), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), church: null },
    ])
    expect(r).toEqual({ '86': 2, '90': 1, '42': centsFromEuro(500), '45': centsFromEuro(24), '48': centsFromEuro(476), '83': centsFromEuro(476) })
  })

  it('puts the church tax of other communities on the line of the Betriebsstätte’s Land; one without a line counts in 83 only', () => {
    expect(federalStateOfAgs('08111000')).toBe('BW')
    expect(churchKennzahl('BW', 'iw')).toBe('73')
    expect(churchKennzahl('HE', 'fs')).toBe('66')
    expect(churchKennzahl('NI', 'iw')).toBeNull()
    expect(churchKennzahl(null, 'ev')).toBe('61')
    const r = wageTaxReturn([{ kind: 'regulaer', employee: 'A', wageTaxEur: centsFromEuro(100), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(8), church: 'ib' }], 'BW')
    expect(r).toEqual({ '86': 1, '42': centsFromEuro(100), '78': centsFromEuro(8), '83': centsFromEuro(108) })
    expect(wageTaxReturn([{ kind: 'regulaer', employee: 'A', wageTaxEur: centsFromEuro(100), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(8), church: 'ib' }], 'NI')).toEqual({ '86': 1, '42': centsFromEuro(100), '83': centsFromEuro(108) })
  })

  it('sums the runs of a period into the Kennzahlen (42, 49, 61/62, 83, 86); a Minijob counts in Kz 86 only (Hinweis Nr. 11)', () => {
    const r = wageTaxReturn([
      { kind: 'regulaer', employee: 'A', wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(24), church: 'ev' },
      { kind: 'regulaer', employee: 'B', wageTaxEur: centsFromEuro(500), soliEur: centsFromEuro(10), churchTaxEur: centsFromEuro(40), church: 'rk' },
      { kind: 'minijob', employee: 'C', wageTaxEur: centsFromEuro(0), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), church: null },
    ])
    expect(r).toEqual({ '86': 3, '42': centsFromEuro(800), '49': centsFromEuro(10), '61': centsFromEuro(24), '62': centsFromEuro(40), '83': centsFromEuro(874) })
  })
})

describe('the entry of a payroll run', () => {
  it('books gross and employer charges as expense, pays the net, owes wage tax and social security', () => {
    expect(
      payrollEntryLines({ kind: 'regulaer', grossEur: centsFromEuro(3_000), wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(24), employeeSocialEur: centsFromEuro(600), employerSocialEur: centsFromEuro(620) }),
    ).toEqual({ ok: true, netEur: centsFromEuro(2_076), lines: { reimbursementEur: 0, wagesEur: centsFromEuro(3_000), employerSocialEur: centsFromEuro(620), employerFlatTaxEur: centsFromEuro(0), netEur: centsFromEuro(2_076), taxesEur: centsFromEuro(324), socialPayableEur: centsFromEuro(1_220) } })
  })

  it('books the pauschale Lohnsteuer as the employer’s expense, owed beside the withheld taxes', () => {
    const r = payrollEntryLines({ kind: 'regulaer', grossEur: centsFromEuro(500), wageTaxEur: centsFromEuro(0), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), employeeSocialEur: centsFromEuro(0), employerSocialEur: centsFromEuro(0), employerFlatTaxEur: centsFromEuro(125) })
    expect(r).toMatchObject({ ok: true, netEur: centsFromEuro(500), lines: { employerFlatTaxEur: centsFromEuro(125), taxesEur: centsFromEuro(125) } })
  })

  it('refuses a run whose deductions exceed the gross', () => {
    expect(payrollEntryLines({ kind: 'regulaer', grossEur: centsFromEuro(100), wageTaxEur: centsFromEuro(300), soliEur: centsFromEuro(0), churchTaxEur: centsFromEuro(0), employeeSocialEur: centsFromEuro(0), employerSocialEur: centsFromEuro(0) })).toMatchObject({ ok: false })
  })
})
