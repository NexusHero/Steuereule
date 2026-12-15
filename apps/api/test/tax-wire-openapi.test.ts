import type { OpenAPIObject } from '@nestjs/swagger'
import { renderTaxUnits } from '../src/common/compile-tax-units.js'
import { readFileSync } from 'node:fs'
import { taxWire } from '@steuereule/core'
import { expect, it } from 'vitest'

// Every numeric leaf of a negotiated JSON request/response must be converted or explicitly
// accounted for. A new DTO using an unrecognised key fails here, even when absent from fixtures.
const unchanged: Record<string, string> = {
  AcquisitionRelatedDto: 'undatedCounted',
  AdvisorChatMessageDto: 'durationMs',
  AdvisorContextDto: 'maxTokens percent usedTokens',
  AdvisorDepthProfileDto: 'costFactor firstWordSeconds samples',
  AdvisorLstbScanMetaDto: 'taxYearOnDocument',
  AdvisorProjectDto: 'taxYear',
  AnnexConfirmationDto: 'unconfirmed',
  AppealDeadlineDto: 'remainingDays',
  AssessmentDeadlineDto: 'remainingDays',
  AssessmentDiffCountsDto: 'deviations notRead positions same',
  AssessmentDiffDto: 'year',
  AssessmentWaitDto: 'days weeks',
  BalanceEstimateDto: 'years',
  BalanceSumDto: 'years',
  CalculationStatusDto: 'conflicts openItems',
  CapitalStatusDto: 'conflicts openItems',
  CapitalYearDto: 'year',
  ChildResponseDto: 'sequenceNumber',
  ChildrenResponseDto: 'count',
  ClearAdvisorConversationResponseDto: 'deletedMessages',
  CockpitStatusDto: 'conflicts openItems unconfirmedItems',
  CockpitSummaryDto: 'openItems taxYear',
  ColdProgressionDto: 'priceChange',
  ColdProgressionTrendDto: 'year',
  CommuteInputsDto: 'homeOfficeDays oneWayKm publicHolidays secondOneWayKm secondTravelDays sickDays travelDays vacationDays workdays',
  CoupleAdvantagePointDto: 'year',
  CoupleComparisonDto: 'year',
  CoupleUnavailableDto: 'year',
  CrossBorderYearDto: 'rate rateChangePercent year',
  ExchangeRateDto: 'rate',
  ExchangeRateNoteDto: 'rate',
  HistoryDeltaDto: 'percent',
  InterviewStateDto: 'openItems',
  LessonNextYearDto: 'year',
  LifeEventDto: 'count year',
  LstbYearConflictDto: 'activeYear documentYear',
  MaskLessonsDto: 'fromYear year',
  MaskedSpanDto: 'end start',
  NGreDetailsDto: 'agreedDays krankentaggeldArbeitgeberProzent nbuvArbeitgeberProzent nonReturnLimit roundTrips',
  OpenItemDto: 'deviations year',
  OwlBalanceDto: 'count',
  ParseReceiptDto: 'business taxYear',
  ParseReceiptResponseDto: 'draftsTaxYear filedInTaxYear',
  ParsedAssessmentNoticeResponseDto: 'explanations taxYearOnDocument',
  ParsedChCertificateResponseDto: 'taxYearOnDocument',
  ParsedChLetterResponseDto: 'taxYearOnDocument',
  ParsedLstbResponseDto: 'taxYearOnDocument',
  ParsedReceiptDataDto: 'originalAmount.cent originalAmount.rappen taxYear',
  ParsedReceiptProcessingDto: 'applied dismissed draftsTaxYear pending',
  ParsedTaxDocumentResponseDto: 'taxYearOnDocument',
  PartnerMonthDto: 'factor taxClass',
  PensionGroupDto: 'allowanceYear sharePercent startYear',
  PensionRoomDto: 'year',
  PensionRoomUnavailableDto: 'year',
  PensionStatusDto: 'conflicts openItems',
  PensionYearDto: 'year',
  PersonExchangeRateEffectDto: 'previousRate rate',
  PersonRealNetDto: 'referenceYear',
  PostAnswerResponseDto: 'openItems',
  PrefillReportDto: 'version',
  PrepaymentSeriesDto: 'backPaymentYears consecutiveBackPayments',
  PrepaymentStateDto: 'projectedFromMonths year',
  PrepaymentYearDto: 'year',
  ProvenanceDto: 'lastYear',
  PutCrossBorderFactsDto: 'daysWithoutReturn',
  PutExchangeRateDto: 'rate',
  PutNGreDto: 'agreedDays krankentaggeldArbeitgeberProzent nbuvArbeitgeberProzent nonReturnLimit roundTrips',
  RealFiguresDto: 'dataYear referenceYear',
  RealValueDto: 'referenceYear',
  RealYearDto: 'year',
  RecordedWageTaxAllowanceDto: 'taxYear validThroughYear',
  RecurringChecklistDto: 'done open year',
  RecurringDetailDto: 'days km',
  RecurringItemDto: 'cutInYears lastYear',
  RefundWaitDto: 'months year',
  RefundWaitTrendDto: 'year',
  RentalDepreciationRateDto: 'ratePercent',
  RentalGroupPropertyDto: 'yearsLeft',
  RentalPropertyFactsDto: 'openItems',
  RentalPropertyYearDto: 'year',
  RentalStatusDto: 'conflicts openItems',
  RepeatedCutYearDto: 'year',
  RolloverProvenanceDto: 'lastYear',
  SavingPerHourDto: 'activeMinutes',
  StatisticsYearDto: 'dataYear year',
  SwissShareDto: 'percent year',
  TaxBalanceDto: 'yearsWithoutFigures',
  TaxClassComparisonDto: 'factor supportedYears',
  TaxEstimateDto: 'laterAmounts',
  TaxRatePartsDto: 'deductions income other tariff',
  TaxRateSplitDto: 'change fromYear rateFrom rateTo toYear',
  TaxRateStepDto: 'rate',
  TaxRateTrendDto: 'year',
  UnusualPositionDto: 'basedOnYears',
  UnusualYearDto: 'year',
  WageColumnDto: 'churchCents grossCents soliCents spouseChurchCents wageTaxCents',
  WageColumnsDto: 'regularClass',
  WageTaxAllowanceDto: 'basisYear firstMonth months taxYear validThroughYear',
  WorkdaysDto: 'commuteDays weekdays workdays',
  YearAnalysisDto: 'year',
  YearDeadlineDto: 'remainingDays',
  YearDiffDto: 'year',
  YearDocumentsDto: 'year',
  YearHistoryEntryDto: 'year',
  YearListItemDto: 'deviations year',
  YearPreviewDto: 'basedOnYear taxYear',
}
const examples: Record<string, string> = {
  lstb: 'lohnsteuer', rente: 'jahresbetrag', kapital: 'kapitalertraege', 'ch-lohnausweis': 'bruttolohn-total',
  vermietung: 'mieteinnahmen', bescheid: 'erstattung',
}

type Schema = {
  'x-money-unit'?: string
  $ref?: string
  type?: string
  properties?: Record<string, Schema>
  items?: Schema
  allOf?: Schema[]
  anyOf?: Schema[]
  oneOf?: Schema[]
}
type Body = { content?: Record<string, { schema?: Schema }> }
type Operation = { requestBody?: Body; responses?: Record<string, Body> }
type Document = { components: { schemas: Record<string, Schema> }; paths: Record<string, Record<string, Operation>> }
const doc = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8')) as Document

// Probe one leaf at a time. Supply discriminators for the polymorphic DTOs used by the field masks.
function probe(schema: Schema, check: (dto: string, field: string, path: string[], sample: (leaf: unknown) => unknown, text: boolean) => void,
  path: string[] = [], dto = '', fields: string[] = [], stack: string[] = [], wrap: (v: unknown) => unknown = v => v): void {
  if (schema.$ref) {
    const name = schema.$ref.split('/').at(-1)!
    if (!stack.includes(name)) probe(doc.components.schemas[name]!, check, path, name, [], [...stack, name], wrap)
    return
  }
  for (const variant of [...schema.allOf ?? [], ...schema.anyOf ?? [], ...schema.oneOf ?? []]) probe(variant, check, path, dto, fields, stack, wrap)
  if (schema.items) probe(schema.items, check, path, dto, fields, stack, v => wrap([v]))
  if (schema.type === 'number' || schema.type === 'integer' || schema.type === 'string') check(dto, fields.join('.'), path, wrap, schema.type === 'string')
  for (const [key, property] of Object.entries(schema.properties ?? {})) {
    const tags: Record<string, string> = {}
    if (schema.properties?.kind) tags.kind = 'erfasst'
    if (schema.properties?.status) tags.status = 'ok'
    if (dto === 'AssessmentFieldDto') tags.id = 'erstattung'
    if (dto === 'SalaryCertificateFieldDto') tags.id = 'bruttolohn-total'
    if (dto === 'ChCertificateFieldDto') tags.field = 'bruttolohn-total'
    if (dto === 'ChLetterFieldDto') tags.field = 'pkArbeitgeberGesamtChf'
    probe(property, check, [...path, key], dto, [...fields, key], stack, v => wrap({ ...tags, [key]: v }))
  }
}

it('keeps the web and API manifest in sync with DTO metadata', () => {
  const compiled = new URL('../../../packages/core/src/interview/tax-units.generated.ts', import.meta.url)
  expect(readFileSync(compiled, 'utf8')).toBe(renderTaxUnits(doc as unknown as OpenAPIObject))
})

function expected(dto: string, field: string, path: string[]) {
  if (unchanged[dto]?.split(' ').includes(field)) return 12
  if (path.some(key => ['percentRange', 'nettoQuote', 'marginal', 'effective', 'baujahr', 'alterBeiRentenbeginn', 'rentenbeginnJahr'].includes(key))) return 12
  if (field.endsWith('Chf') || ['ChCertificateFieldDto', 'ChLetterFieldDto', 'SalaryCertificateFieldDto', 'PutSalaryCertificateFieldDto'].includes(dto)) return { rappen: 1200 }
  return { cent: 1200 }
}

it('covers every numeric and text DTO leaf on negotiated routes in both directions', () => {
  const failures = new Set<string>()
  let count = 0
  let texts = 0
  for (const [template, methods] of Object.entries(doc.paths)) {
    const route = template.split('/')[4] ?? ''
    const url = template.replace('{jahr}', '2025').replace('{feld}', examples[route] ?? 'field')
    if (!taxWire.applies(url)) continue
    for (const op of Object.values(methods)) {
      for (const body of [op.requestBody, ...Object.values(op.responses ?? {})]) {
        const schema = body?.content?.['application/json']?.schema
        if (!schema) continue
        probe(schema, (dto, field, path, sample, text) => {
          const label = template + ' ' + path.join('.') + ' (' + dto + '.' + field + ')'
          const property = doc.components.schemas[dto]?.properties?.[field]
          const marker = property?.['x-money-unit']
          if (text) {
            texts++
            try {
              const concrete = marker === 'cent' || marker === 'rappen'
              const plain = sample(concrete ? '12' : 'source')
              const encoded = taxWire.encode(url, plain)
              const wanted = concrete ? sample({ [marker]: 1200 }) : plain
              if (JSON.stringify(encoded) !== JSON.stringify(wanted)) failures.add('text ' + label)
              if (JSON.stringify(taxWire.decode(url, encoded)) !== JSON.stringify(plain)) failures.add('decode ' + label)
            } catch {
              failures.add('text error ' + label)
            }
            return
          }
          count++
          if (!marker && !unchanged[dto]?.split(' ').includes(field)) failures.add('unclassified ' + label)
          try {
            const sent = taxWire.encode(url, sample(12))
            if (JSON.stringify(sent) !== JSON.stringify(sample(expected(dto, field, path)))) failures.add(label)
            if (JSON.stringify(taxWire.decode(url, sent)) !== JSON.stringify(sample(12))) failures.add('decode ' + label)
          } catch {
            failures.add('error ' + label)
          }
        })
      }
    }
  }
  expect(count).toBeGreaterThan(1000)
  expect(texts).toBeGreaterThan(1000)
  expect([...failures]).toEqual([])
})

it('preserves both currencies in generated metadata for string-valued fields', () => {
  const properties = {
    fee: { type: 'string', 'x-money-unit': 'rappen' },
    paid: { type: 'string', 'x-money-unit': 'cent' },
  }
  const spec = { components: { schemas: {} }, paths: {
    '/v1/steuerjahre/{jahr}/kinder': { put: { requestBody: { content: { 'application/json': { schema: { properties } } } } } },
  } }
  const generated = renderTaxUnits(spec as unknown as OpenAPIObject)
  expect(generated).toContain("text_rappen: 'fee'")
  expect(generated).toContain("text_cent: 'paid'")
})
