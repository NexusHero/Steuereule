import {
  officialMonthlyRate,
  annualAverageRate,
  chfFromRappen,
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

/** Compatibility with the estimate while its N-Gre inputs still use major units. */
function optionalFrancs(value: Rappen | null): number | undefined {
  return value == null ? undefined : chfFromRappen(value)
}

/** The Anlage-N-Gre input from what is stored — one place for the estimate and every other reader. */
export function nGreInputFromRecord(record: CrossBorderSalaryStatementRecord, rate: ExchangeRate): NGreInput {
  const values = salaryCertificateValuesFromRecord(record)
  const n = record.nGre
  return {
    grossWageChf: values['bruttolohn-total'] ?? 0,
    // Deducted only when the allowance is part of Ziffer 8 (ADR-0093); null is a record from before the question.
    familienzulagenChf: n.familienzulagenImBruttolohn === false ? 0 : (optionalFrancs(n.familienzulagenChf) ?? 0),
    ahvContributionsChf: values['ahv-beitraege'] ?? 0,
    withholdingTaxChf: values.quellensteuer ?? 0,
    krankentaggeldChf: (optionalFrancs(n.krankentaggeldChf) ?? 0),
    pkArbeitnehmerChf: (optionalFrancs(n.pkArbeitnehmerChf) ?? 0),
    pkArbeitgeberChf: (optionalFrancs(n.pkArbeitgeberChf) ?? 0),
    pkArbeitnehmerGesamtChf: values['berufliche-vorsorge'],
    pkArbeitgeberGesamtChf: optionalFrancs(n.pkArbeitgeberGesamtChf),
    steuerfreiesKrankentaggeldChf: optionalFrancs(n.steuerfreiesKrankentaggeldChf),
    steuerfreiesUnfalltaggeldChf: optionalFrancs(n.steuerfreiesUnfalltaggeldChf),
    taggeldQuelle: isDailyBenefitSource(n.taggeldQuelle) ? n.taggeldQuelle : null,
    krankentaggeldArbeitgeberProzent: optionalAmount(n.krankentaggeldArbeitgeberProzent),
    krankentaggeldArbeitgeberChf: optionalFrancs(n.krankentaggeldArbeitgeberChf),
    nbuvArbeitgeberProzent: optionalAmount(n.nbuvArbeitgeberProzent),
    nbuvArbeitgeberChf: optionalFrancs(n.nbuvArbeitgeberChf),
    rate: rate.rate,
  }
}
