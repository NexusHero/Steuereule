import { describe, expect, it } from 'vitest'
import type { CaseDigest } from './advisor'
import { enteredEmployeeExpenses, unusedSavingsLevers } from './advisor-tasks'

const DIGEST: CaseDigest = {
  taxYear: 2025,
  filingStatus: 'einzel',
  profession: 'IT & Software',
  lstbPersonA: { grossWageEur: 65000, wageTaxEur: 12500, socialSecurityEur: 12000 },
  crossBorder: {
    isCrossBorderCh: false,
    grossWageChf: null,
    withholdingTaxChf: null,
    pillar3aChf: null,
    healthInsuranceChf: null,
    dailySicknessBenefitChf: null,
    nonReturnDays: null,
  },
  commuteAndWorkdays: {
    workdays: 220,
    homeOfficeAnswer: 'Nie',
    homeOfficeDays: 0,
    distanceKm: 15,
  },
  catalogExpenses: {
    hasTraining: false,
    relocationCostsEur: null,
    donationsEur: null,
    selfPaidKvPvEur: null,
    riesterEur: null,
    doubleHouseholdRentEur: null,
  },
  childrenCount: 0,
  rentalObjectsCount: 0,
  capitalGainEur: null,
  priorYearComparison: { donationsEur: 200 },
  openOwlHints: [],
  printoutMissingFields: [],
  estimatedRefundEur: null,
}

const ids = (digest: CaseDigest) => unusedSavingsLevers(digest).map((lever) => lever.id)

describe('unused savings levers (#501)', () => {
  it('always asks about what the app has no field for', () => {
    const levers = unusedSavingsLevers(DIGEST)
    for (const id of ['arbeitsmittel', 'pflege-behinderung', 'vorjahre']) {
      expect(levers.find((lever) => lever.id === id)?.state, id).toBe('unknown')
    }
  })

  it('reads household services, health costs and wage replacement off the case, now that the app has fields for them', () => {
    const further = { answeredQuestions: 5, filingStatusAnswered: true, singleParent: false, pension: null, rentals: { rentEur: null, expensesEur: null, loanInterestEur: null }, capital: { withheldTaxCent: null, saverAllowanceUsedCent: null, depot: null }, sideJobGrossEur: null, severanceEur: null, filingDeadline: null, voluntaryFilingDeadline: null }
    const empty = unusedSavingsLevers({ ...DIGEST, furtherFacts: { ...further, wageReplacementEur: null, healthCostsEur: null, householdServicesEur: null } })
    expect(empty.find((lever) => lever.id === 'haushaltsnah')?.state).toBe('unused')
    expect(empty.find((lever) => lever.id === 'gesundheit')?.state).toBe('unused')
    expect(empty.some((lever) => lever.id === 'progressionsvorbehalt')).toBe(false)
    const filled = unusedSavingsLevers({ ...DIGEST, furtherFacts: { ...further, wageReplacementEur: 8000, healthCostsEur: 900, householdServicesEur: 1200 } })
    expect(filled.map((lever) => lever.id)).not.toEqual(expect.arrayContaining(['haushaltsnah']))
    expect(filled.some((lever) => lever.id === 'gesundheit')).toBe(false)
    expect(filled.find((lever) => lever.id === 'progressionsvorbehalt')?.state).toBe('unknown')
  })

  it('names a field the case leaves empty, and stops naming it once it is filled', () => {
    const empty: CaseDigest = { ...DIGEST, catalogExpenses: { ...DIGEST.catalogExpenses, donationsEur: null }, commuteAndWorkdays: { ...DIGEST.commuteAndWorkdays, homeOfficeDays: null } }
    expect(ids(empty)).toEqual(expect.arrayContaining(['spenden', 'homeoffice']))
    const filled: CaseDigest = { ...DIGEST, catalogExpenses: { ...DIGEST.catalogExpenses, donationsEur: 300 }, commuteAndWorkdays: { ...DIGEST.commuteAndWorkdays, homeOfficeDays: 80 } }
    expect(ids(filled)).not.toContain('spenden')
    expect(ids(filled)).not.toContain('homeoffice')
  })

  it('adds the levers of the user’s situation only when it applies', () => {
    const plain: CaseDigest = { ...DIGEST, childrenCount: 0, rentalObjectsCount: 0, filingStatus: 'einzel', crossBorder: { ...DIGEST.crossBorder, isCrossBorderCh: false } }
    for (const id of ['kinder', 'vermietung', 'veranlagungsart', 'grenzgaenger']) expect(ids(plain), id).not.toContain(id)
    const family: CaseDigest = { ...plain, childrenCount: 2, rentalObjectsCount: 1, filingStatus: 'zusammen', crossBorder: { ...DIGEST.crossBorder, isCrossBorderCh: true } }
    expect(ids(family)).toEqual(expect.arrayContaining(['kinder', 'vermietung', 'veranlagungsart', 'grenzgaenger']))
  })

  it('asks for the amount of a training the user only said yes to', () => {
    const yes: CaseDigest = { ...DIGEST, catalogExpenses: { ...DIGEST.catalogExpenses, hasTraining: true, trainingCostsEur: null } }
    expect(ids(yes)).toContain('fortbildung-betrag')
    expect(ids(yes)).not.toContain('fortbildung')
  })
})

describe('levers from the entered work-related expenses (§ 9a, § 39a EStG)', () => {
  const withWork = (distanceKm: number | null, workdays: number | null, trainingCostsEur: number | null): CaseDigest => ({
    ...DIGEST,
    taxYear: 2025,
    commuteAndWorkdays: { ...DIGEST.commuteAndWorkdays, distanceKm, workdays, homeOfficeDays: 0 },
    catalogExpenses: { ...DIGEST.catalogExpenses, hasTraining: trainingCostsEur !== null, trainingCostsEur, relocationCostsEur: null, doubleHouseholdRentEur: null },
  })

  it('adds up only what is entered, never a guess', () => {
    expect(enteredEmployeeExpenses(withWork(null, null, null))).toBeNull()
    // 2025: 10 km × 0,30 € × 200 days = 600 €, plus 400 € training.
    expect(enteredEmployeeExpenses(withWork(10, 200, 400))).toBe(1000)
  })

  it('asks for forgotten items just under the lump sum, not far below it', () => {
    expect(ids(withWork(10, 200, 400))).toContain('pauschale-knapp') // 1.000 € against 1.230 €
    expect(ids(withWork(5, 200, null))).not.toContain('pauschale-knapp') // 300 €
  })

  it('suggests the wage tax allowance more than 600 € over the lump sum', () => {
    // 30 km in 2025: 20 × 0,30 + 10 × 0,38 = 9,80 € × 220 days = 2.156 €; 926 € over the lump sum.
    expect(ids(withWork(30, 220, null))).toContain('freibetrag-39a')
    // 25 km: 7,90 € × 220 = 1.738 €; only 508 € over.
    expect(ids(withWork(25, 220, null))).not.toContain('freibetrag-39a')
  })

  it('names the prepayment adjustment the app proposes, from the same core (#652)', () => {
    expect(ids(DIGEST)).not.toContain('vorauszahlungen-anpassen')
    const lowered = unusedSavingsLevers({ ...DIGEST, prepaymentProposal: { year: 2026, kind: 'reduce', fixedEur: 10000, targetEur: 5100, nextDueDate: '2026-06-10', projected: true } })
    const lever = lowered.find((l) => l.id === 'vorauszahlungen-anpassen')
    expect(lever?.state).toBe('unused')
    expect(lever?.label).toContain('Herabsetzung der Vorauszahlungen 2026 von 10000 € auf 5100 € beantragen (§ 37 Abs. 3 EStG)')
    expect(lever?.label).toContain('10.06.2026')
    expect(lever?.label).toContain('hochgerechnet')
    const raised = unusedSavingsLevers({ ...DIGEST, prepaymentProposal: { year: 2026, kind: 'increase', fixedEur: 4000, targetEur: 7000, nextDueDate: '2026-09-10', projected: false } })
    expect(raised.find((l) => l.id === 'vorauszahlungen-anpassen')?.label).toContain('Erhöhung der Vorauszahlungen 2026 von 4000 € auf 7000 €')
  })

  // #650: the lever reads the same core rule as the app (wageTaxAllowance), not a rule of its own.
  it('stays silent at exactly 600 € over the lump sum and speaks one euro above (§ 39a Abs. 2 Satz 4 „nicht übersteigen“)', () => {
    expect(ids(withWork(null, null, 1830))).not.toContain('freibetrag-39a')
    expect(ids(withWork(null, null, 1831))).toContain('freibetrag-39a')
  })

  it('counts donations and health costs towards the 600 € as well, as the law does', () => {
    const digest = withWork(null, null, 1530) // 300 € over the lump sum
    expect(ids(digest)).not.toContain('freibetrag-39a')
    const withDonations: CaseDigest = { ...digest, catalogExpenses: { ...digest.catalogExpenses, donationsEur: 301 } }
    expect(ids(withDonations)).toContain('freibetrag-39a')
  })

  it('names the annual Freibetrag the core computes and the duty to file', () => {
    const lever = unusedSavingsLevers(withWork(null, null, 3230)).find((l) => l.id === 'freibetrag-39a')
    expect(lever?.label).toContain('2000 €')
    expect(lever?.label).toContain('§ 46 Abs. 2 Nr. 4')
  })
})
