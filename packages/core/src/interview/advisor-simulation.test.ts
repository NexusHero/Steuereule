import { asCents } from '../common/cents'
import { applyCandidateToDigest } from './advisor-simulation'
import { describe, expect, it } from 'vitest'
import {
  commuterAllowanceFrom,
  evaluateAdvisorTurn,
  extractAmountNear,
  simulateAdvisorFieldDelta,
  simulatedDraftEffect,
  statedHomeOfficeDays,
  workAllowancesOf,
  type AdvisorFieldSimulation,
  type CaseDigest,
} from './advisor'

/** The simulation's figures; fails the test when it reports the effect as not computable. */
function computed(sim: AdvisorFieldSimulation): Extract<AdvisorFieldSimulation, { kind: 'computed' }> {
  if (sim.kind !== 'computed') throw new Error(`expected a computed simulation, missing: ${sim.missing.join(', ')}`)
  return sim
}

function notComputable(sim: AdvisorFieldSimulation): Extract<AdvisorFieldSimulation, { kind: 'not-computable' }> {
  if (sim.kind !== 'not-computable') throw new Error(`expected no figure, got a delta of ${sim.deltaEur} €`)
  return sim
}

const base: CaseDigest = {
  taxYear: 2025,
  filingStatus: 'einzel',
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
  commuteAndWorkdays: { workdays: 220, homeOfficeAnswer: 'Nie', homeOfficeDays: 0, distanceKm: 20 },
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
  priorYearComparison: { donationsEur: null },
  openOwlHints: [],
  printoutMissingFields: [],
  estimatedRefundEur: 420,
}

const withWork = (work: Partial<CaseDigest['commuteAndWorkdays']>, year = 2025): CaseDigest => ({
  ...base,
  taxYear: year,
  commuteAndWorkdays: { ...base.commuteAndWorkdays, ...work },
})

describe('commuterAllowanceFrom', () => {
  it('is zero without workdays or without a distance', () => {
    expect(commuterAllowanceFrom(0, 30, 2025)).toBe(0)
    expect(commuterAllowanceFrom(100, 0, 2025)).toBe(0)
    expect(commuterAllowanceFrom(-5, 30, 2025)).toBe(0)
  })

  it('pays 0,30 € for the first 20 km and 0,38 € above until 2025 (§ 9 Abs. 1 Nr. 4 EStG)', () => {
    // 100 days × (20 km × 0,30 + 10 km × 0,38) = 100 × 9,80
    expect(commuterAllowanceFrom(100, 30, 2025)).toBe(980)
  })

  it('pays 0,38 € from the first kilometre from 2026', () => {
    expect(commuterAllowanceFrom(100, 30, 2026)).toBe(1140)
  })

  it("has no amount for a year without parameters instead of applying another year's rates", () => {
    expect(commuterAllowanceFrom(100, 30, 2001)).toBeNull()
  })
})

describe('workAllowancesOf', () => {
  it('uses the saved amounts at chat opening and reprices a changed route with rounding and the non-car cap', () => {
    const saved = withWork({
      storedWays: 1, travelDays: 137, distanceKm: 30, homeOfficeDays: 80,
      meansOfTransport: { transport: 'oepnv', secondTransport: null },
      savedAllowance: { commuteDays: 137, commuteCents: asCents(134300), homeOfficeCents: asCents(48000) },
    })
    expect(workAllowancesOf(saved)).toMatchObject({ commuteDays: 137, commuteEur: 1343, homeOfficeEur: 480 })
    const changed = (km: string) => workAllowancesOf(applyCandidateToDigest(saved, 'commute', 'oneWayKm', km))
    expect(changed('160').commuteEur).toBe(4500)
    expect(changed('11').commuteEur).toBe(453)
    expect(workAllowancesOf(withWork({ storedWays: 1, travelDays: 137, distanceKm: 30 })).commuteEur).toBeNull()
  })

  it('splits the workdays into commute days and the stated home-office days', () => {
    const work = workAllowancesOf(withWork({ workdays: 200, homeOfficeDays: 50, distanceKm: 10 }))
    expect(work.homeOfficeDays).toBe(50)
    expect(work.homeOfficeEur).toBe(300)
    expect(work.commuteDays).toBe(150)
    // 150 days × 10 km × 0,30 €
    expect(work.commuteEur).toBe(450)
  })

  it('has no commute amount while the distance is missing', () => {
    expect(workAllowancesOf(withWork({ distanceKm: null })).commuteEur).toBeNull()
  })

  it('derives the days from the answer "Fast immer", capped at the 210-day maximum', () => {
    const work = workAllowancesOf(withWork({ workdays: 220, homeOfficeDays: null, homeOfficeAnswer: 'Fast immer' }))
    expect(work.homeOfficeDays).toBe(210)
    expect(work.homeOfficeEur).toBe(1260)
    // 220 stated workdays, 210 of them at home
    expect(work.commuteDays).toBe(10)
  })

  it('assumes no workday count: without one the days of an answer and the commute days stay open', () => {
    const work = workAllowancesOf(withWork({ workdays: null, homeOfficeDays: null, homeOfficeAnswer: 'Fast immer' }))
    expect(work.homeOfficeDays).toBeNull()
    expect(work.homeOfficeEur).toBeNull()
    expect(work.commuteDays).toBeNull()
    expect(work.commuteEur).toBeNull()
  })

  it('derives about 30 % of the workdays from "1–2 Tage pro Woche"', () => {
    const work = workAllowancesOf(withWork({ homeOfficeDays: null, homeOfficeAnswer: '1–2 Tage pro Woche' }))
    expect(work.homeOfficeDays).toBe(66)
    expect(work.commuteDays).toBe(154)
  })

  it('assumes no home-office day for any other answer', () => {
    expect(workAllowancesOf(withWork({ homeOfficeDays: null, homeOfficeAnswer: 'Nie' })).homeOfficeDays).toBe(0)
    expect(workAllowancesOf(withWork({ homeOfficeDays: null, homeOfficeAnswer: null })).homeOfficeDays).toBe(0)
  })

  it('uses the 2022 limits of 5 € and 120 days', () => {
    const work = workAllowancesOf(withWork({ homeOfficeDays: 200 }, 2022))
    expect(work.commuteDays).toBe(20) // 220 less 200 actual days, regardless of the tax cap
    expect(work.homeOfficeDays).toBe(120)
    expect(work.homeOfficeEur).toBe(600)
  })

  it("names no amount for a year without parameters instead of borrowing another year's limits", () => {
    const fast = workAllowancesOf(withWork({ workdays: 220, homeOfficeDays: null, homeOfficeAnswer: 'Fast immer' }, 2001))
    expect(fast.homeOfficeEur).toBeNull()
    expect(fast.commuteEur).toBeNull()
    const stated = workAllowancesOf(withWork({ homeOfficeDays: 300 }, 2001))
    expect(stated.homeOfficeEur).toBeNull()
  })
})

describe('simulateAdvisorFieldDelta: what the mask holds now', () => {
  const full: CaseDigest = {
    ...base,
    commuteAndWorkdays: { workdays: 210, homeOfficeAnswer: 'Fast immer', homeOfficeDays: 12, distanceKm: 33 },
    catalogExpenses: {
      hasTraining: true,
      trainingCostsEur: 640,
      relocationCostsEur: 1500,
      donationsEur: 80,
      selfPaidKvPvEur: null,
      riesterEur: 300,
      doubleHouseholdRentEur: 7200,
      workExpenses: { professionalBodiesEur: 120, workEquipmentEur: null },
    },
    furtherFacts: { healthCostsEur: 900 } as CaseDigest['furtherFacts'],
    crossBorder: {
      isCrossBorderCh: false,
      grossWageChf: null,
      withholdingTaxChf: null,
      pillar3aChf: 7000,
      healthInsuranceChf: 4200,
      dailySicknessBenefitChf: 300,
      nonReturnDays: null,
    },
  }
  const prev = (screen: Parameters<typeof simulateAdvisorFieldDelta>[1], field: string, d: CaseDigest = full) =>
    simulateAdvisorFieldDelta(d, screen, field, '1').previousValue

  it('reads each interview field as the user entered it', () => {
    expect(prev('interview', 'spenden-betrag')).toBe('80')
    expect(prev('interview', 'gesundheit-betrag')).toBe('900')
    expect(prev('interview', 'spenden')).toBe('Ja')
    expect(prev('interview', 'homeoffice')).toBe('Fast immer')
    expect(prev('interview', 'weg')).toBe('33')
    expect(prev('interview', 'tage')).toBe('210')
    expect(prev('interview', 'fortbildung')).toBe('Ja')
    expect(prev('interview', 'fortbildung-kosten')).toBe('640')
    expect(prev('interview', 'umzug-kosten')).toBe('1500')
    expect(prev('interview', 'dhf-miete')).toBe('7200')
    expect(prev('interview', 'riester-betrag')).toBe('300')
  })

  it('reads the commute-mask and the Lohnsteuerbescheinigung fields', () => {
    expect(prev('commute', 'oneWayKm')).toBe('33')
    expect(prev('commute', 'homeOfficeDays')).toBe('12')
    expect(prev('commute', 'professionalBodiesEur')).toBe('120')
    expect(prev('lstb', 'bruttoarbeitslohn')).toBe('65000')
    expect(prev('lstb', 'lohnsteuer')).toBe('12500')
    expect(prev('lstb', 'sozialversicherung')).toBe('12000')
  })

  it('reads the Swiss Lohnausweis fields', () => {
    expect(prev('chLohnausweis', 'krankenkasseChf')).toBe('4200')
    expect(prev('chLohnausweis', 'krankentaggeldChf')).toBe('300')
    expect(prev('chLohnausweis', 'saeule3aChf')).toBe('7000')
  })

  it('reads nothing that is not entered, and nothing for an unknown field', () => {
    const empty = base
    expect(prev('interview', 'spenden-betrag', empty)).toBeNull()
    expect(prev('interview', 'gesundheit-betrag', empty)).toBeNull()
    expect(prev('interview', 'spenden', empty)).toBe('Nein')
    expect(prev('interview', 'fortbildung', empty)).toBe('Nein')
    expect(prev('interview', 'fortbildung-kosten', empty)).toBeNull()
    expect(prev('interview', 'umzug-kosten', empty)).toBeNull()
    expect(prev('interview', 'dhf-miete', empty)).toBeNull()
    expect(prev('interview', 'riester-betrag', empty)).toBeNull()
    expect(prev('commute', 'professionalBodiesEur', empty)).toBeNull()
    expect(prev('commute', 'workEquipmentEur')).toBeNull()
    expect(prev('interview', 'no-such-field')).toBeNull()
    expect(prev('lstb', 'no-such-field')).toBeNull()
  })

  it('reads a missing distance, workday count and Lohnsteuerbescheinigung as not entered', () => {
    const open: CaseDigest = {
      ...base,
      lstbPersonA: { grossWageEur: null, wageTaxEur: null, socialSecurityEur: null },
      commuteAndWorkdays: { workdays: null, homeOfficeAnswer: null, homeOfficeDays: null, distanceKm: null },
    }
    expect(prev('interview', 'weg', open)).toBeNull()
    expect(prev('interview', 'tage', open)).toBeNull()
    expect(prev('commute', 'oneWayKm', open)).toBeNull()
    expect(prev('commute', 'homeOfficeDays', open)).toBeNull()
    expect(prev('lstb', 'bruttoarbeitslohn', open)).toBeNull()
    expect(prev('lstb', 'lohnsteuer', open)).toBeNull()
    expect(prev('lstb', 'sozialversicherung', open)).toBeNull()
    expect(prev('chLohnausweis', 'krankenkasseChf', open)).toBeNull()
    expect(prev('chLohnausweis', 'krankentaggeldChf', open)).toBeNull()
    expect(prev('chLohnausweis', 'saeule3aChf', open)).toBeNull()
  })
})

describe('simulateAdvisorFieldDelta: what a new value does to the refund', () => {
  const delta = (screen: Parameters<typeof simulateAdvisorFieldDelta>[1], field: string, value: string, d: CaseDigest = base) =>
    computed(simulateAdvisorFieldDelta(d, screen, field, value)).deltaEur

  it('a higher gross wage with the same withheld tax lowers the refund; more Lohnsteuer or Sozialversicherung raises it', () => {
    expect(delta('lstb', 'bruttoarbeitslohn', '80000')).toBeLessThan(0)
    expect(delta('lstb', 'lohnsteuer', '15000')).toBeGreaterThan(0)
    expect(delta('lstb', 'sozialversicherung', '15000')).toBeGreaterThan(0)
  })

  it('never lets a negative entry go below zero', () => {
    expect(delta('lstb', 'lohnsteuer', '-500')).toBe(delta('lstb', 'lohnsteuer', '0'))
  })

  it('treats an entry without digits as 0', () => {
    expect(delta('interview', 'spenden-betrag', 'abc')).toBe(delta('interview', 'spenden-betrag', '0'))
  })

  it('counts further work expenses and the commute-mask distance and home-office days', () => {
    expect(delta('commute', 'workEquipmentEur', '900')).toBeGreaterThan(0)
    expect(delta('commute', 'oneWayKm', '35')).toBeGreaterThan(0)
    // Home-office days replace commute days, so with a long distance more days can lower the sum.
    const noCommute = withWork({ distanceKm: 0 })
    expect(delta('commute', 'homeOfficeDays', '100', noCommute)).toBeGreaterThanOrEqual(0)
  })

  it('counts costs entered on the interview screens', () => {
    expect(delta('interview', 'umzug-kosten', '2500')).toBeGreaterThan(0)
    expect(notComputable(simulateAdvisorFieldDelta(base, 'interview', 'dhf-miete', '800')).missing).toEqual(['second-home-period'])
    expect(notComputable(simulateAdvisorFieldDelta(base, 'interview', 'riester-betrag', '3000')).missing).toEqual(['riester-allowances'])
    expect(delta('interview', 'tage', '230')).toBeGreaterThan(0)
    expect(delta('interview', 'weg', '40')).toBeGreaterThan(0)
  })

  it('a training "Nein" or "Ja" without costs changes nothing, with costs it does', () => {
    expect(delta('interview', 'fortbildung', 'Ja')).toBe(0)
    const trained: CaseDigest = { ...base, catalogExpenses: { ...base.catalogExpenses, hasTraining: true, trainingCostsEur: 900 } }
    expect(delta('interview', 'fortbildung', 'Nein', trained)).toBeLessThan(0)
  })

  it('reads "Fast immer" as home-office days that replace commute days', () => {
    // At 30 km a commute day is worth 9,80 €, a home-office day 6 €: swapping 210 days lowers the refund.
    const far = withWork({ distanceKm: 30 })
    const fast = computed(simulateAdvisorFieldDelta(far, 'interview', 'homeoffice', 'Fast immer'))
    const never = computed(simulateAdvisorFieldDelta(far, 'interview', 'homeoffice', 'Nie'))
    expect(fast.afterRefundEur).toBeLessThan(never.afterRefundEur)
    expect(never.deltaEur).toBe(0)
  })

  it('leaves the refund alone for an unknown field or for fields the simulation does not know', () => {
    expect(delta('interview', 'no-such-field', '100')).toBe(0)
    expect(delta('chLohnausweis', 'saeule3aChf', '100')).toBe(0)
  })

  it('keeps its exact figures when every input is stated', () => {
    expect(simulateAdvisorFieldDelta(base, 'interview', 'spenden-betrag', '500')).toEqual({
      kind: 'computed',
      previousValue: null,
      beforeRefundEur: 874,
      afterRefundEur: 1042,
      deltaEur: 168,
    })
    expect(simulateAdvisorFieldDelta(base, 'commute', 'oneWayKm', '35')).toEqual({
      kind: 'computed',
      previousValue: '20',
      beforeRefundEur: 874,
      afterRefundEur: 1327,
      deltaEur: 453,
    })
    expect(delta('lstb', 'lohnsteuer', '15000')).toBe(2500)
    expect(delta('commute', 'oneWayKm', '35', withWork({}, 2026))).toBe(447)
  })
})

describe('simulateAdvisorFieldDelta: no figure from invented inputs', () => {
  it('names the missing Lohnsteuerbescheinigung figures instead of assuming a wage', () => {
    const open: CaseDigest = { ...base, lstbPersonA: { grossWageEur: null, wageTaxEur: null, socialSecurityEur: null } }
    const sim = notComputable(simulateAdvisorFieldDelta(open, 'interview', 'spenden-betrag', '500'))
    expect(sim.missing).toEqual(['gross-wage', 'wage-tax', 'social-security'])
    expect(sim.previousValue).toBeNull()
  })

  it('names only the wage figure that is missing', () => {
    const open: CaseDigest = { ...base, lstbPersonA: { ...base.lstbPersonA, wageTaxEur: null } }
    expect(notComputable(simulateAdvisorFieldDelta(open, 'interview', 'spenden-betrag', '500')).missing).toEqual(['wage-tax'])
  })

  it('stays open when the draft enters the missing wage itself: the figure before it is unknown', () => {
    const open: CaseDigest = { ...base, lstbPersonA: { ...base.lstbPersonA, grossWageEur: null } }
    expect(notComputable(simulateAdvisorFieldDelta(open, 'lstb', 'bruttoarbeitslohn', '65000')).missing).toEqual(['gross-wage'])
  })

  it('needs the distance when the change moves days between the commute and home office', () => {
    const noDistance = withWork({ distanceKm: null })
    expect(notComputable(simulateAdvisorFieldDelta(noDistance, 'commute', 'homeOfficeDays', '100')).missing).toEqual(['distance'])
    expect(notComputable(simulateAdvisorFieldDelta(noDistance, 'interview', 'homeoffice', 'Fast immer')).missing).toEqual(['distance'])
    expect(notComputable(simulateAdvisorFieldDelta(noDistance, 'interview', 'tage', '200')).missing).toEqual(['distance'])
  })

  it('counts an unknown distance as no commute where the change does not depend on it, as the estimate does', () => {
    const noDistance = withWork({ distanceKm: null })
    expect(computed(simulateAdvisorFieldDelta(noDistance, 'interview', 'spenden-betrag', '500')).deltaEur).toBeGreaterThan(0)
    // Entering the distance itself starts from no commute.
    expect(computed(simulateAdvisorFieldDelta(noDistance, 'commute', 'oneWayKm', '35')).deltaEur).toBeGreaterThan(0)
  })

  it('needs the workdays for a commute instead of assuming 220', () => {
    const noDays = withWork({ workdays: null })
    expect(notComputable(simulateAdvisorFieldDelta(noDays, 'interview', 'spenden-betrag', '500')).missing).toEqual(['workdays'])
  })

  it('needs the workdays to turn a home-office answer into days', () => {
    const noDays = withWork({ workdays: null, distanceKm: 0, homeOfficeDays: null, homeOfficeAnswer: null })
    expect(notComputable(simulateAdvisorFieldDelta(noDays, 'interview', 'homeoffice', 'Fast immer')).missing).toEqual(['workdays'])
  })

  it('has no figure for a year without tax parameters', () => {
    const sim = notComputable(simulateAdvisorFieldDelta(withWork({}, 2001), 'interview', 'spenden-betrag', '500'))
    expect(sim.missing).toEqual(['tax-year'])
  })

  describe('cross-border commuters', () => {
    const grenz: CaseDigest = {
      ...base,
      crossBorder: {
        isCrossBorderCh: true,
        grossWageChf: 100000,
        withholdingTaxChf: 4000,
        pillar3aChf: null,
        healthInsuranceChf: null,
        dailySicknessBenefitChf: null,
        nonReturnDays: null,
      },
    }

    it('assumes no Swiss wage, no withholding tax, no exchange rate and no pension contributions', () => {
      const open: CaseDigest = { ...grenz, taxYear: 2026, crossBorder: { ...grenz.crossBorder, grossWageChf: null, withholdingTaxChf: null } }
      const sim = notComputable(simulateAdvisorFieldDelta(open, 'chLohnausweis', 'krankenkasseChf', '4200'))
      expect(sim.missing).toEqual(['gross-wage-chf', 'withholding-tax-chf', 'chf-exchange-rate', 'retirement-provision'])
    })

    it("takes the year's exchange rate from the exchange-rate table", () => {
      // 2025 has a published annual average rate; the pension contributions are not in the digest.
      expect(notComputable(simulateAdvisorFieldDelta(grenz, 'chLohnausweis', 'krankenkasseChf', '4200')).missing).toEqual(['retirement-provision'])
    })
  })
})

describe('simulatedDraftEffect', () => {
  it('passes the figures of a computed simulation on', () => {
    expect(simulatedDraftEffect({ kind: 'computed', previousValue: null, beforeRefundEur: 100, afterRefundEur: 150, deltaEur: 50 })).toEqual({
      beforeRefundEur: 100,
      afterRefundEur: 150,
      deltaEur: 50,
    })
  })

  it('marks a draft open and names what is missing, in words', () => {
    expect(simulatedDraftEffect({ kind: 'not-computable', previousValue: null, missing: ['gross-wage', 'distance'] })).toEqual({
      beforeRefundEur: 0,
      afterRefundEur: 0,
      deltaEur: 0,
      effect: 'not-computable',
      effectHint: 'Die Wirkung lässt sich noch nicht berechnen, dafür fehlt: Bruttoarbeitslohn, einfache Entfernung zur Arbeit.',
    })
  })
})


describe('extractAmountNear', () => {
  it('returns null when the topic is not named at all', () => {
    expect(extractAmountNear('Ich habe 250 € bezahlt', /spend/i)).toBeNull()
  })

  it('ignores a zero amount', () => {
    expect(extractAmountNear('0 € gespendet', /spend/i)).toBeNull()
  })
})

describe('statedHomeOfficeDays', () => {
  it('reads the day count the user named', () => {
    expect(statedHomeOfficeDays('an 40 Tagen im Homeoffice')).toBe(40)
    expect(statedHomeOfficeDays('an 40 Homeoffice-Tagen')).toBe(40)
  })

  it('reads no day count from zero days or from no number at all', () => {
    expect(statedHomeOfficeDays('an 0 Tagen')).toBeNull()
    expect(statedHomeOfficeDays('manchmal im Homeoffice')).toBeNull()
  })
})

describe('the home-office fallback turn', () => {
  it('mentions the days already in the file when no count is stated', () => {
    const turn = evaluateAdvisorTurn({ message: 'Was ist mit dem Homeoffice?', digest: withWork({ homeOfficeDays: 40 }) })
    expect(turn.replyText).toContain('In deiner Akte stehen bisher 40 Homeoffice-Tage (240 €).')
    expect(turn.meta.action).toBeUndefined()
  })

  it('names the 2022 limits for that year', () => {
    const turn = evaluateAdvisorTurn({ message: 'Was ist mit dem Homeoffice?', digest: withWork({}, 2022) })
    expect(turn.replyText).toContain('Tagespauschale von 5 €')
    expect(turn.replyText).toContain('höchstens 120 Tage = 600 € im Jahr')
  })

  it('names no prior-year donation and drafts none when the case holds no prior-year amount', () => {
    const asked = evaluateAdvisorTurn({ message: 'Spenden aus dem Vorjahr prüfen', digest: base })
    expect(asked.replyText).not.toContain('Im Vorjahr hattest du')
    expect(asked.meta.choices?.some((choice) => choice.startsWith('Wie im Vorjahr'))).toBe(false)
    const takeover = evaluateAdvisorTurn({ message: 'Übernimm die Spenden aus dem Vorjahr', digest: base })
    expect(takeover.meta.action).toBeUndefined()
  })

  it('tells which input is missing on a draft instead of a euro figure', () => {
    const open: CaseDigest = { ...base, lstbPersonA: { grossWageEur: null, wageTaxEur: null, socialSecurityEur: null } }
    const turn = evaluateAdvisorTurn({ message: 'Ich habe 400 € gespendet.', digest: open })
    expect(turn.meta.action).toMatchObject({
      field: 'spenden-betrag',
      deltaEur: 0,
      effect: 'not-computable',
      effectHint: 'Die Wirkung lässt sich noch nicht berechnen, dafür fehlt: Bruttoarbeitslohn, einbehaltene Lohnsteuer, Sozialversicherungsbeiträge.',
    })
  })

  it('names no rate and drafts nothing for a year without parameters', () => {
    const turn = evaluateAdvisorTurn({ message: 'Ich war an 80 Tagen im Homeoffice', digest: withWork({}, 2001) })
    expect(turn.replyText).toContain('Für das Steuerjahr 2001')
    expect(turn.replyText).not.toMatch(/\d+ €/)
    expect(turn.meta.action).toBeUndefined()
  })

  it('says the days stay below the Arbeitnehmer-Pauschbetrag when the whole sum does', () => {
    // 200 days × 6 € = 1.200 € and no commute day left: below the 1.230 € the tax office applies anyway.
    const turn = evaluateAdvisorTurn({ message: 'Ich war an 200 Tagen im Homeoffice', digest: withWork({ distanceKm: 8, workdays: 100, homeOfficeDays: 0 }) })
    expect(turn.replyText).toContain('rund 1.200 € – weniger als der Arbeitnehmer-Pauschbetrag von 1.230 €')
  })

  it('says only the part above the Pauschbetrag acts when the days lift the sum over it', () => {
    // Before: no expenses at all. After: 210 days × 6 € = 1.260 €, above 1.230 €.
    const turn = evaluateAdvisorTurn({ message: 'Ich war an 210 Tagen im Homeoffice', digest: withWork({ distanceKm: 0, homeOfficeDays: 0 }) })
    expect(turn.replyText).toContain('Ein Teil davon geht im Arbeitnehmer-Pauschbetrag von 1.230 € auf')
    expect(turn.replyText).not.toContain('weniger als der Arbeitnehmer-Pauschbetrag')
  })

  it('adds no Pauschbetrag remark for cross-border commuters', () => {
    const grenz: CaseDigest = { ...withWork({ distanceKm: 0 }), crossBorder: { ...base.crossBorder, isCrossBorderCh: true } }
    const turn = evaluateAdvisorTurn({ message: 'Ich war an 80 Tagen im Homeoffice', digest: grenz })
    expect(turn.replyText).not.toContain('Arbeitnehmer-Pauschbetrag')
  })
})

it('previews decimal money at the recorded scale and leaves an unreadable draft alone', () => {
  expect(applyCandidateToDigest(base, 'lstb', 'lohnsteuer', '8.134,09').lstbPersonA.wageTaxEur).toBe(8134.09)
  expect(applyCandidateToDigest(base, 'chLohnausweis', 'krankenkasseChf', '3.593').crossBorder.healthInsuranceChf).toBe(3593)
  expect(applyCandidateToDigest(base, 'lstb', 'lohnsteuer', '8134.09').lstbPersonA.wageTaxEur).toBe(8134.09)
  expect(applyCandidateToDigest(base, 'chLohnausweis', 'krankentaggeldChf', '412,35').crossBorder.dailySicknessBenefitChf).toBe(412.35)
  expect(applyCandidateToDigest(base, 'chLohnausweis', 'krankenkasseChf', '1480,20').crossBorder.healthInsuranceChf).toBe(1480.2)
  expect(applyCandidateToDigest(base, 'lstb', 'lohnsteuer', 'unlesbar')).toBe(base)
})
