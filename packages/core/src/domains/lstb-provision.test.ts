import { describe, expect, it } from 'vitest'
import { deductibleSocialSecurityEur, provisionFromWageTaxCertificate, sumProvision } from './lstb-provision'
import type { PersonProvision } from './provision'

describe('deductibleSocialSecurityEur (§ 10 Abs. 2 Satz 1 Nr. 1 EStG)', () => {
  it('takes the tax-free subsidies of Zeile 24 off', () => {
    expect(deductibleSocialSecurityEur(18_000, 5_000)).toBe(13_000)
  })
  it('no subsidy recorded: the contributions as they are', () => {
    expect(deductibleSocialSecurityEur(18_000, null)).toBe(18_000)
  })
  it('never below 0', () => {
    expect(deductibleSocialSecurityEur(3_000, 5_000)).toBe(0)
  })
})

describe('provisionFromWageTaxCertificate (§ 10 Abs. 1 Nr. 2, 3, 3a EStG)', () => {
  const lines = { rvArbeitnehmer: 7_000, rvArbeitgeber: 7_100, kvArbeitnehmer: 4_000, pvArbeitnehmer: 900, avArbeitnehmer: 1_000, zuschuesseKvPv: 300, zuschussPv: 80 }

  it('maps the lines one to one', () => {
    expect(provisionFromWageTaxCertificate(lines)).toEqual({
      kind: 'known',
      provision: {
        pensionOwnEur: 7_000,
        pensionEmployerEur: 7_100,
        healthBasicEur: 4_000,
        healthWithSickPayEur: 4_000,
        careEur: 900,
        employerSubsidyEur: 300,
        employerCareSubsidyEur: 80,
        otherEur: 1_000,
        reducedOtherCap: true,
      },
    })
  })

  it('without subsidies the subsidy is 0 and the care part unsplit', () => {
    const result = provisionFromWageTaxCertificate({ ...lines, zuschuesseKvPv: null, zuschussPv: null })
    expect(result.kind === 'known' && result.provision.employerSubsidyEur).toBe(0)
    expect(result.kind === 'known' && result.provision.employerCareSubsidyEur).toBeUndefined()
  })

  it('a missing employer share (Zeile 22) is unknown, never the employee share', () => {
    expect(provisionFromWageTaxCertificate({ ...lines, rvArbeitgeber: null })).toEqual({ kind: 'unknown', missing: ['rvArbeitgeber'] })
  })

  it('names every missing line', () => {
    expect(provisionFromWageTaxCertificate({ rvArbeitgeber: 7_100, pvArbeitnehmer: 900 })).toEqual({ kind: 'unknown', missing: ['rvArbeitnehmer', 'kvArbeitnehmer', 'avArbeitnehmer'] })
  })

  it('0 is a recorded line', () => {
    expect(provisionFromWageTaxCertificate({ ...lines, rvArbeitnehmer: 0, rvArbeitgeber: 0 }).kind).toBe('known')
  })
})

describe('sumProvision', () => {
  const german: PersonProvision = { pensionOwnEur: 3_000, pensionEmployerEur: 3_000, healthBasicEur: 1_500, healthWithSickPayEur: 1_500, careEur: 400, employerSubsidyEur: 0, otherEur: 500, reducedOtherCap: true }
  const swiss: PersonProvision = { pensionOwnEur: 4_000, pensionEmployerEur: 4_500, healthBasicEur: 3_600, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 700, reducedOtherCap: false }

  it('adds every line and keeps the lower cap', () => {
    expect(sumProvision(german, swiss)).toEqual({
      pensionOwnEur: 7_000,
      pensionEmployerEur: 7_500,
      healthBasicEur: 5_100,
      healthWithSickPayEur: 1_500,
      careEur: 400,
      employerSubsidyEur: 0,
      employerCareSubsidyEur: undefined,
      otherEur: 1_200,
      reducedOtherCap: true,
    })
  })

  it('adds the care subsidies when one side has them', () => {
    expect(sumProvision({ ...german, employerCareSubsidyEur: 60 }, swiss).employerCareSubsidyEur).toBe(60)
  })

  it('the 2.800 € cap only when neither has the lower one', () => {
    expect(sumProvision({ ...german, reducedOtherCap: false }, swiss).reducedOtherCap).toBe(false)
  })
})
