import { annexNGreMinor, asCents, ceilToUnit, WHOLE_EURO, type Cents, type Range } from '@steuereule/core'
import { crossBorderStatusFromAnswers, exchangeRateFromRecord, nGreRappenFromRecord } from '../ch-salary-certificate/salary-certificate-data.js'
import { isShadowId } from '../common/person-ids.js'
import { jointPartnerOf } from '../common/read-audit.js'
import { answersFrom } from '../interview/answers.js'
import type { TaxCaseReader, TaxCasePart, TaxCaseRecords } from '../tax-case/tax-case.reader.js'
import { TaxEstimateService, type BusinessEstimateSource } from '../tax-estimate/tax-estimate.service.js'
import type { AssumptionsDto, AssumptionStepDto } from './dto/year-preview.dto.js'

function shift(before: Range<Cents>, difference: number) {
  return {from:asCents(before.from+difference),to:asCents(before.to+difference)}
}

function overlay(cases: TaxCaseReader, target:string, year:number, replacement: TaxCaseRecords['salaryStatement']): TaxCaseReader {
  return {
    async read<P extends TaxCasePart>(user:string, period:number, parts: readonly P[]) {
      const current = await cases.read(user,period,parts)
      if (target !== user || period !== year || !parts.includes('salaryStatement' as P)) return current
      return {...current,salaryStatement:replacement}
    },
  }
}

async function swissSteps(cases: TaxCaseReader, owner:string, target:string, year:number, before:Range<Cents>, business?:BusinessEstimateSource) {
  const person = owner===target ? 'A' as const : 'B' as const
  const {salaryStatement:record,interviewRows} = await cases.read(target,year,['salaryStatement','interviewRows'])
  if (!record) return []
  const status = crossBorderStatusFromAnswers(answersFrom(interviewRows),year,record)
  const rate = exchangeRateFromRecord(record)
  const missing = (reason:string):AssumptionStepDto[] => [{person,rule:'credit',missing:reason},{person,rule:'allowance',missing:reason}]
  if (!status || status==='kein-grenzgaenger' || !rate) return missing('status')
  const details = record.nGre
  if (typeof record.fields.quellensteuer !== 'number' || typeof details.familienzulagenChf !== 'number' ||
      (details.familienzulagenChf>0 && details.familienzulagenImBruttolohn == null)) return missing('proof')
  const base = { person,before,rate:rate.rate,rateSource:rate.mode + ' ' + rate.month }
  const numbers = annexNGreMinor(nGreRappenFromRecord(record,rate))
  const originalEur = numbers.assessed.withholdingTaxEur
  const alternativeEur = ceilToUnit(numbers.eur.z25,WHOLE_EURO)
  const steps:AssumptionStepDto[] = [{...base,rule:'credit',originalEur,alternativeEur,after:shift(before,alternativeEur-originalEur)}]
  if (!details.familienzulagenChf || details.familienzulagenImBruttolohn !== true) return [...steps,{...base,rule:'allowance' as const,missing:'proof'}]
  // Disregard the documented deduction only in an isolated reader. Recompute the entire couple through the normal estimate.
  const variant = {...record,nGre:{...details,familienzulagenImBruttolohn:false}}
  const altered = await new TaxEstimateService(overlay(cases,target,year,variant),business).getState(owner,year)
  if (altered.kind !== 'spanne') steps.push({...base,rule:'allowance',missing:'estimate'})
  else steps.push({...base,rule:'allowance',originalEur:numbers.assessed.wageEur,
    alternativeEur:annexNGreMinor(nGreRappenFromRecord(variant,rate)).assessed.wageEur,after:altered.result})
  return steps
}

export async function compareAssumptions(cases:TaxCaseReader,owner:string,year:number,business?:BusinessEstimateSource):Promise<AssumptionsDto> {
  const result = await new TaxEstimateService(cases,business).getState(owner,year)
  if (result.kind !== 'spanne') return {year,steps:[{person:'A',rule:'payment',missing:'estimate'}]}
  const {coupling,interviewRows} = await cases.read(owner,year,['coupling','interviewRows'])
  const partner = jointPartnerOf(coupling,owner)
  const steps = await swissSteps(cases,owner,owner,year,result.result,business)
  if (partner && isShadowId(partner) && coupling?.personAUserId === owner) steps.push(...await swissSteps(cases,owner,partner,year,result.result,business))
  const answers = answersFrom(interviewRows)
  const gate = answers['vorauszahlungen-gate']
  const zero = gate==='Nein' || (gate==='Ja' && /^0+(?:[,.]0+)?$/.test(answers['vorauszahlungen-betrag'] ?? ''))
  const paid = result.prepayments ?? (zero ? asCents(0) : undefined)
  steps.push(paid !== undefined ? { person:'A',rule:'payment',originalEur:paid,alternativeEur:asCents(0),before:result.result,after:shift(result.result,-paid) }
    : { person:'A',rule:'payment',missing:'paid' })
  return {year,steps}
}
