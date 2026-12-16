import {
  asCents, centsFromEuro, getTaxYearParameters, householdReductionCents, isSupportedIncomeTaxYear,
  sumCents, wholeShare, UNCERTAINTY_PER_ITEM, type Cents, type IncomeTaxYear, type PersonProvision, type Range,
} from '@steuereule/core'
import type { InterviewAnswerRecord } from '../interview/interview-answer.repository.js'
import { incomeAnswers, recordedCents } from '../interview/answers.js'

type Values = ReturnType<typeof incomeAnswers>['values']
const zero = asCents(0)

/** Read monetary answers directly. A postponed answer stays a marker and never becomes a numeric string. */
export function estimateInterview(rows: readonly InterviewAnswerRecord[], year: number) {
  const { answers, values } = incomeAnswers(rows)
  const amount = (key: string) => recordedCents(values[key])
  const enabled = (gate: string, key: string) => values[gate] === 'Ja' ? amount(key) : zero
  const basic = enabled('kv-pv', 'kv-pv-betrag')
  const care = enabled('kv-pv', 'pv-betrag')
  const withSickPay = answers['kv-krankengeld'] === 'Ja'
  const rate = isSupportedIncomeTaxYear(year) ? getTaxYearParameters(year).provision.sickPayReductionRate : 0
  const provision: PersonProvision<Cents> = {
    pensionOwnEur: answers.altersvorsorge === 'Ja'
      ? sumCents(amount('av-rv-betrag'), amount('av-versorgungswerk-betrag'), amount('av-basisrente-betrag')) : zero,
    pensionEmployerEur: zero, healthBasicEur: basic, healthWithSickPayEur: withSickPay ? basic : zero, careEur: care,
    employerSubsidyEur: zero,
    otherEur: sumCents(enabled('kv-pv', 'kv-wahl-betrag'), enabled('versicherungen', 'versicherungen-betrag')),
    reducedOtherCap: answers.altersvorsorge === 'Ja' && answers['av-ksk'] === 'Ja',
  }
  const replacement = values['lohnersatz-betrag']
  const prepayment = values['vorauszahlungen-betrag']
  if (answers['vorauszahlungen-gate'] === 'Ja' && prepayment !== undefined && prepayment !== 'spaeter' && prepayment !== '' &&
      (typeof prepayment !== 'number' || prepayment < 0)) throw new Error('Invalid stored vorauszahlungen-betrag')
  return {
    answers, values, provision,
    prepayments: enabled('vorauszahlungen-gate', 'vorauszahlungen-betrag'),
    wageReplacement: answers.lohnersatz !== 'Ja' ? zero : typeof replacement === 'number' ? replacement : null,
    numbers: {
      healthCareContributions: sumCents(wholeShare(basic, withSickPay ? 1 - rate : 1), care),
      donations: enabled('spenden', 'spenden-betrag'),
      relocationCosts: enabled('umzug', 'umzug-kosten'),
      trainingCosts: enabled('fortbildung', 'fortbildung-kosten'),
    },
  }
}

/** Apply each § 35a cap once after combining the two spouses' payments. */
export function householdCredits(year: IncomeTaxYear, ...people: Values[]): Cents {
  const params = getTaxYearParameters(year).householdServices
  const total = (key: string) => sumCents(...people.map(p => p['haushalt-gate'] === 'Ja' ? recordedCents(p[key]) : zero))
  return sumCents(
    householdReductionCents(total('haushalt-minijob-betrag'), params.minijobRate, params.minijobMaxEur),
    householdReductionCents(total('haushalt-dienstleistung-betrag'), params.servicesRate, params.servicesMaxEur),
    householdReductionCents(total('haushalt-handwerker-betrag'), params.craftsmenRate, params.craftsmenMaxEur),
  )
}

export function deferredRange(result: Range<Cents>, count: number): Range<Cents> {
  return { from: result.from, to: sumCents(result.to, centsFromEuro(UNCERTAINTY_PER_ITEM * count)) }
}
