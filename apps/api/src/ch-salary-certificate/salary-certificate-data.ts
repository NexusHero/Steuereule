import {
  officialMonthlyRate,
  annualAverageRate,
  chfFromRappen,
  asRappen,
  majorText,
  convertRappen,
  WHOLE_EURO,
  euroFromCents,
  type Rappen,
  isDailyBenefitSource,
  swissTreatyStatus,
  actualRate,
  type Answers,
  type CrossBorderStatus,
  type SalaryCertificateValues,
  type ExchangeRate,
  type NGreInput,
} from '@steuereule/core'
import type { CrossBorderSalaryStatementRecord } from './ch-salary-certificate.repository.js'

export function statementText(value: Rappen | 'unklar' | null | undefined) {
  return typeof value === 'number' ? majorText(value) : value ?? null
}

export function statementFrancs(value: Rappen | 'unklar' | null | undefined) {
  return typeof value === 'number' ? chfFromRappen(value) : null
}

/** The existing estimate and form lines require whole EUR at the chosen Lohnausweis rate. */
export function wholeEurosFromStatement(value: Rappen, rate: number) {
  return euroFromCents(convertRappen(value, rate, WHOLE_EURO))
}

export function salaryCertificateValuesFromRecord(record: CrossBorderSalaryStatementRecord | null): SalaryCertificateValues {
  const values: SalaryCertificateValues = {}
  if (record === null) return values
  for (const [fieldId, stored] of Object.entries(record.fields)) {
    if (typeof stored === 'number') values[fieldId as keyof SalaryCertificateValues] = chfFromRappen(stored)
  }
  return values
}

export function exchangeRateFromRecord(record: CrossBorderSalaryStatementRecord | null): ExchangeRate | null {
  if (record === null || record.exchangeRateMonth === null || record.exchangeRateValue === null || record.exchangeRateMode === null) {
    return null
  }
  if (record.exchangeRateMode === 'amtlich') return officialMonthlyRate(record.exchangeRateMonth, record.exchangeRateValue)
  if (record.exchangeRateMode === 'jahresdurchschnitt') return annualAverageRate(record.exchangeRateMonth, record.exchangeRateValue)
  if (record.exchangeRateReceiptId === null) return null
  return actualRate(record.exchangeRateMonth, record.exchangeRateValue, record.exchangeRateReceiptId)
}

export function crossBorderStatusFromAnswers(answers: Answers, year: number, record: CrossBorderSalaryStatementRecord | null): CrossBorderStatus | null {
  const residence = answers['ch-wohnsitz']
  if (residence !== 'Deutschland' && residence !== 'Schweiz') return null
  const daysStr = answers['ch-nichtrueckkehrtage']
  if (residence === 'Schweiz') return 'kein-grenzgaenger'
  if (!daysStr || !/^\d+$/.test(daysStr)) return null
  const days = Number(daysStr)
  if (!Number.isInteger(days)) return null
  const n = record?.nGre
  return swissTreatyStatus(residence, days, {
    year,
    agreedDays: optionalAmount(n?.agreedDays) ?? null,
    roundTrips: optionalAmount(n?.roundTrips) ?? null,
    nonReturnLimit: optionalAmount(n?.nonReturnLimit) ?? null,
  })
}

function optionalAmount(value: string | null | undefined): number | undefined {
  return value === null || value === undefined ? undefined : Number(value)
}

/** Single assembly for the integer calculation and the older history input. */
function assembleNGreInput<T extends number>(record: CrossBorderSalaryStatementRecord, rate: ExchangeRate, project: (amount: Rappen) => T): NGreInput<T> {
  const values = record.fields
  const n = record.nGre
  const optional = (value: Rappen | 'unklar' | null | undefined) => typeof value === 'number' ? project(value) : undefined
  const zero = project(asRappen(0))
  return {
    grossWageChf: optional(values['bruttolohn-total']) ?? zero,
    // Deducted only when the allowance is part of Ziffer 8 (ADR-0093); null is a record from before the question.
    familienzulagenChf: n.familienzulagenImBruttolohn === false ? zero : (optional(n.familienzulagenChf) ?? zero),
    ahvContributionsChf: optional(values['ahv-beitraege']) ?? zero,
    withholdingTaxChf: optional(values.quellensteuer) ?? zero,
    krankentaggeldChf: (optional(n.krankentaggeldChf) ?? zero),
    pkArbeitnehmerChf: (optional(n.pkArbeitnehmerChf) ?? zero),
    pkArbeitgeberChf: (optional(n.pkArbeitgeberChf) ?? zero),
    pkArbeitnehmerGesamtChf: optional(values['berufliche-vorsorge']),
    pkArbeitgeberGesamtChf: optional(n.pkArbeitgeberGesamtChf),
    steuerfreiesKrankentaggeldChf: optional(n.steuerfreiesKrankentaggeldChf),
    steuerfreiesUnfalltaggeldChf: optional(n.steuerfreiesUnfalltaggeldChf),
    taggeldQuelle: isDailyBenefitSource(n.taggeldQuelle) ? n.taggeldQuelle : null,
    krankentaggeldArbeitgeberProzent: optionalAmount(n.krankentaggeldArbeitgeberProzent),
    krankentaggeldArbeitgeberChf: optional(n.krankentaggeldArbeitgeberChf),
    nbuvArbeitgeberProzent: optionalAmount(n.nbuvArbeitgeberProzent),
    nbuvArbeitgeberChf: optional(n.nbuvArbeitgeberChf),
    rate: rate.rate,
  }
}

export function nGreRappenFromRecord(record: CrossBorderSalaryStatementRecord, rate: ExchangeRate): NGreInput<Rappen> {
  return assembleNGreInput(record, rate, amount => amount)
}

export function nGreInputFromRecord(record: CrossBorderSalaryStatementRecord, rate: ExchangeRate): NGreInput {
  return assembleNGreInput(record, rate, chfFromRappen)
}
