import { euroFromCents, type Cents } from '@steuereule/core'
import {
  annexNGreMinor,
  wageAmountsForEstimate,
  sumEuroAmounts,
  wageTaxCertificateStatus,
  type WageFacts,
  type WorkExpenseParts,
} from '@steuereule/core'
import type { CrossBorderSalaryStatementRepository } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import { exchangeRateFromRecord, nGreRappenFromRecord } from '../ch-salary-certificate/salary-certificate-data.js'
import type { CommuteInputs } from '../commute/commute.repository.js'
import { answersFrom } from '../interview/answers.js'
import type { InterviewAnswerRepository } from '../interview/interview-answer.repository.js'
import type { WageTaxCertificateRepository } from '../lstb/lstb.repository.js'
import { workExpenseParts } from '../tax-estimate/tax-estimate.service.js'

// The facts of one person and year as the Verlauf and the Abgabe both read them (ADR-0098): one
// reading, so the version frozen at submission and the Verlauf's „heute erklärt“ cannot drift apart.

type LstbRecord = Awaited<ReturnType<WageTaxCertificateRepository['findForUserAndYear']>>
type ChRecord = Awaited<ReturnType<CrossBorderSalaryStatementRepository['findForUserAndYear']>>
type InterviewRows = Awaited<ReturnType<InterviewAnswerRepository['findAllForUserAndYear']>>

/** Both certificates can apply to the same person in a year with a job change. */
export function wageFacts(lstbRecord: LstbRecord, chRecord: ChRecord): WageFacts | null {
  const german = germanWage(lstbRecord)
  const swiss = swissWage(chRecord)
  if (!german) return swiss
  if (!swiss) return german
  return {
    ...german,
    gross: sumEuroAmounts(german.gross, swiss.gross),
    wageTax: sumEuroAmounts(german.wageTax, swiss.wageTax),
    socialSecurity: sumEuroAmounts(german.socialSecurity, swiss.socialSecurity),
    source: 'lohn_de_ch',
    exchangeRate: swiss.exchangeRate,
  }
}

function germanWage(record: LstbRecord): WageFacts | null {
  if (!record) return null
  const state = wageTaxCertificateStatus(wageAmountsForEstimate(record))
  if (state.kind !== 'vollstaendig') return null
  const amount = (v: Cents | null | undefined) => v == null ? 0 : euroFromCents(v)
  return {
    gross: state.bruttoarbeitslohn,
    wageTax: state.lohnsteuer,
    solidaritaetszuschlag: amount(record.solidaritaetszuschlag),
    churchTax: sumEuroAmounts(amount(record.kirchensteuer), amount(record.kirchensteuerEhegatte)),
    socialSecurity: state.sozialversicherung,
    source: 'lohnsteuerbescheinigung',
    exchangeRate: null,
  }
}

function swissWage(chRecord: ChRecord): WageFacts | null {
  const rate = exchangeRateFromRecord(chRecord)
  if (chRecord === null || rate === null) return null
  const input = nGreRappenFromRecord(chRecord, rate)
  if (input.grossWageChf === 0 && chRecord.fields['bruttolohn-total'] !== 0) return null
  const rows = annexNGreMinor(input).eur
  return {
    gross: euroFromCents(rows.z23),
    wageTax: euroFromCents(rows.z25),
    solidaritaetszuschlag: 0,
    churchTax: 0,
    socialSecurity: sumEuroAmounts(euroFromCents(rows.z82), euroFromCents(rows.z85)),
    source: 'lohnausweis',
    exchangeRate: { rate: rate.rate, period: rate.month },
  }
}

/** The Werbungskosten parts today's answers claim; null when nothing is entered or the core cannot read it. */
export function todaysWorkExpenses(year: number, path: CommuteInputs | null, rows: InterviewRows): WorkExpenseParts | null {
  if (path === null && rows.length === 0) return null
  try {
    return workExpenseParts(year, path, answersFrom(rows))
  } catch {
    return null
  }
}
