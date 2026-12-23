import type { TFunction } from 'i18next'
import { wageFieldValue } from '../../forms/wageFieldValue'
import { formatChf, formatEuro, attendance, toGermanDate, commuteCalendarByWay, ISO_WEEKDAYS } from '@steuereule/core'
import type { RentalFieldDto, ChSalaryCertificateResponseDto, CommuteInputsDto, YearDraftDtoPayload } from '@steuereule/api-client'
import type { APP_NS } from '../../i18n/resources'
import type { TileFacts } from '../shared/tiles'

export type Tr = TFunction<typeof APP_NS>
export type Person = 'A' | 'B'
export type Journey = {
  kind: 'days'
  second: boolean
  saved: number | null
  count: number | null
  dates: string[]
  unresolved: boolean
  calculated: number | null
  distance: number | null
}
export type Topic = {
  id: string
  person: Person
  label: string
  value: string
  needsCheck: boolean
  question: string
  explanation: string
  action: string
  reason: string
  data: Journey | { kind: 'rent'; propertyId: string; field: RentalFieldDto } | { kind: 'allowance'; saved: boolean | null; gross: string; amount: string; amountChf: number; grossChf: number | null }
}

export function travel(tr: Tr, count: number | null) {
  return count == null ? tr('cockpit.reading.open') : tr('cockpit.reading.travel', { count })
}

function routes(tr: Tr, year: number, person: Person, inputs: CommuteInputsDto, derived: number | undefined, calendar?: YearDraftDtoPayload): Topic[] {
  const days = calendar && 'days' in calendar ? calendar.days : []
  const counts = attendance(days)
  const split = !!inputs.secondFrom
  const calculatedWays = split && derived !== undefined ? commuteCalendarByWay(year, {
    ...inputs, workdays: ISO_WEEKDAYS.filter(day => inputs.workdays?.includes(day)),
  }) : null
  return (split ? [1, 2] : [1]).map(number => {
    const second = number === 2
    const saved = (second ? inputs.secondTravelDays : inputs.travelDays) ?? null
    const rows = days.filter(d => d.job === number)
    const dates = rows.filter(d => d.kind === 'office').map(d => toGermanDate(d.date) ?? d.date)
    const unresolved = rows.some(d => counts.unresolved.includes(d.date))
    const count = unresolved || !rows.length ? null : second ? counts.annual.second : counts.annual.first
    const calculated = split ? calculatedWays?.[number - 1]?.commuteDays ?? null : derived ?? null
    const distance = (second ? inputs.secondOneWayKm : inputs.oneWayKm) ?? null
    const prior = saved ?? calculated
    const value = travel(tr, prior)
    const gap = count !== null && prior !== null ? Math.abs(count - prior) : 0
    return {
      id: 'days-' + person + '-' + number, person, value,
      label: split ? tr('cockpit.reading.route', { number }) : tr('cockpit.reading.way'),
      needsCheck: count !== null && count !== (saved ?? calculated),
      question: tr('cockpit.reading.dayQuestion'),
      explanation: (gap ? tr('cockpit.reading.dayGap', { count: gap }) + ' ' : '') + tr('cockpit.reading.dayInfo', { before: value, after: travel(tr, count) }),
      action: tr('cockpit.reading.dayCheck'),
      reason: tr('cockpit.reading.dayWhy'),
      data: { kind: 'days', saved, count, dates, second, calculated, distance, unresolved },
    }
  })
}

export function includedText(tr: Tr, answer: boolean | null) {
  if (answer === null) return tr('cockpit.reading.open')
  return tr(answer ? 'cockpit.reading.included' : 'cockpit.reading.extra')
}

function allowance(tr: Tr, person: Person, ch?: ChSalaryCertificateResponseDto | null): Topic[] {
  const value = ch?.nGre?.familienzulagenChf
  if (!value || !ch) return []
  const saved = ch.nGre.familienzulagenImBruttolohn ?? null
  const amount = formatChf(value)
  const gross = wageFieldValue(ch, 'bruttolohn-total')
  return [{
    id: 'allowance-' + person, person,
    label: tr('cockpit.reading.family'), value: includedText(tr, saved), needsCheck: saved === null,
    question: tr('cockpit.reading.chQuestion', { amount }),
    explanation: tr('cockpit.reading.chIntro', { person }),
    reason: tr('grenzgaenger.nGre.felder.familienzulagenImBruttolohnHilfe'),
    action: tr('cockpit.reading.checkAllowance'),
    data: { kind: 'allowance', saved, amount, amountChf: value, grossChf: gross, gross: gross == null ? tr('cockpit.reading.open') : formatChf(gross) },
  }]
}

export function reviewTopics(tr: Tr, year: number, facts: TileFacts, a?: YearDraftDtoPayload, b?: YearDraftDtoPayload): Topic[] {
  const topics: Topic[] = []
  if (facts.path === 'ch' && !facts.pendingTiles?.has('ch')) topics.push(...allowance(tr, 'A', facts.ch))
  if (facts.partner?.joint && !facts.partner.pending && facts.answers['partner-ausland'] === 'Ja, in die Schweiz') topics.push(...allowance(tr, 'B', facts.partner.ch))
  if (facts.commute?.inputs && !facts.pendingTiles?.has('arbeitsweg')) topics.push(...routes(tr, year, 'A', facts.commute.inputs, facts.commute.workdays?.commuteDays, a))
  if (facts.partner?.joint && !facts.partner.pending && facts.partner.commute?.inputs) topics.push(...routes(tr, year, 'B', facts.partner.commute.inputs, facts.partner.commute.workdays?.commuteDays, b))
  if (!facts.pendingTiles?.has('vermietung')) facts.rental?.properties?.forEach((property, i) => {
    const field = property.mieteinnahmen
    if (!field) return
    const name = [property.strasse, property.hausnummer].filter(Boolean).join(' ') || tr('cockpit.hero.property', { number: i + 1 })
    topics.push({
      id: 'rent-' + property.id, person: 'A', label: tr('cockpit.reading.rent') + ' · ' + name,
      value: field.kind === 'erfasst' && field.value !== undefined ? formatEuro(field.value) : tr(field.kind === 'unklar' ? 'cockpit.reading.unknown' : 'cockpit.reading.open'),
      needsCheck: field.kind !== 'erfasst', question: tr('cockpit.reading.rentQuestion'), explanation: tr('cockpit.reading.rentInfo'),
      action: tr('cockpit.reading.checkRent'), reason: tr('cockpit.reading.rentWhy'), data: { kind: 'rent', propertyId: property.id, field },
    })
  })
  return topics
}
