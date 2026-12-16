import { asCents, euroFromCents, type Cents } from '@steuereule/core'
import {
  annexNGreMinor,
  certificateInCents,
  wageTaxCertificateStatus,
  type WageFacts,
  type WorkExpenseParts,
} from '@steuereule/core'
import type { CrossBorderSalaryStatementRepository } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import { exchangeRateFromRecord, nGreRappenFromRecord } from '../ch-salary-certificate/salary-certificate-data.js'
import type { CommuteInputs } from '../commute/commute.repository.js'
import { incomeAnswers } from '../interview/answers.js'
import type { InterviewAnswerRepository } from '../interview/interview-answer.repository.js'
import type { WageTaxCertificateRepository } from '../lstb/lstb.repository.js'
import { workExpensePartsCents } from '../tax-estimate/tax-estimate.service.js'

// The facts of one person and year as the Verlauf and the Abgabe both read them (ADR-0098): one
// reading, so the version frozen at submission and the Verlauf's „heute erklärt“ cannot drift apart.

type LstbRecord = Awaited<ReturnType<WageTaxCertificateRepository['findForUserAndYear']>>
type ChRecord = Awaited<ReturnType<CrossBorderSalaryStatementRepository['findForUserAndYear']>>
type InterviewRows = Awaited<ReturnType<InterviewAnswerRepository['findAllForUserAndYear']>>

/** Both certificates can apply to the same person in a year with a job change. */
export function wageFacts(lstbRecord: LstbRecord, chRecord: ChRecord): WageFacts | null {
  const wage = wageFactsCents(lstbRecord, chRecord)
  return wage && {
    ...wage, gross: euroFromCents(wage.gross), wageTax: euroFromCents(wage.wageTax),
    solidaritaetszuschlag: euroFromCents(wage.solidaritaetszuschlag), churchTax: euroFromCents(wage.churchTax),
    socialSecurity: euroFromCents(wage.socialSecurity),
  }
}

export function wageFactsCents(lstbRecord: LstbRecord, chRecord: ChRecord): WageFacts<Cents> | null {
  const german = germanWage(lstbRecord)
  const swiss = swissWage(chRecord)
  if (!german) return swiss
  if (!swiss) return german
  return {
    ...german,
    gross: asCents(german.gross + swiss.gross),
    wageTax: asCents(german.wageTax + swiss.wageTax),
    socialSecurity: asCents(german.socialSecurity + swiss.socialSecurity),
    source: 'lohn_de_ch',
    exchangeRate: swiss.exchangeRate,
  }
}

function germanWage(record: LstbRecord): WageFacts<Cents> | null {
  if (!record) return null
  const state = wageTaxCertificateStatus(certificateInCents(record))
  if (state.kind !== 'vollstaendig') return null
  const amount = (v: Cents | null | undefined) => v ?? asCents(0)
  return {
    gross: state.bruttoarbeitslohn,
    wageTax: state.lohnsteuer,
    solidaritaetszuschlag: amount(record.solidaritaetszuschlag),
    churchTax: asCents(amount(record.kirchensteuer) + amount(record.kirchensteuerEhegatte)),
    socialSecurity: state.sozialversicherung,
    source: 'lohnsteuerbescheinigung',
    exchangeRate: null,
  }
}

function swissWage(chRecord: ChRecord): WageFacts<Cents> | null {
  const rate = exchangeRateFromRecord(chRecord)
  if (chRecord === null || rate === null) return null
  const input = nGreRappenFromRecord(chRecord, rate)
  if (input.grossWageChf === 0 && chRecord.fields['bruttolohn-total'] !== 0) return null
  const rows = annexNGreMinor(input).eur
  return {
    gross: rows.z23,
    wageTax: rows.z25,
    solidaritaetszuschlag: asCents(0),
    churchTax: asCents(0),
    socialSecurity: asCents(rows.z82 + rows.z85),
    source: 'lohnausweis',
    exchangeRate: { rate: rate.rate, period: rate.month },
  }
}

/** The Werbungskosten parts today's answers claim; null when nothing is entered or the core cannot read it. */
export function todaysWorkExpenses(year: number, path: CommuteInputs | null, rows: InterviewRows): WorkExpenseParts | null {
  const w = todaysWorkExpensesCents(year, path, rows)
  return w && {
    fahrtweg: euroFromCents(w.fahrtweg), homeoffice: euroFromCents(w.homeoffice),
    arbeitsmittel: euroFromCents(w.arbeitsmittel), sonstiges: euroFromCents(w.sonstiges),
  }
}

export function todaysWorkExpensesCents(year: number, path: CommuteInputs | null, rows: InterviewRows): WorkExpenseParts<Cents> | null {
  if (path === null && rows.length === 0) return null
  try {
    return workExpensePartsCents(year, path, incomeAnswers(rows).values)
  } catch {
    return null
  }
}
