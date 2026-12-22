import {
  rentalControllerGet, rentalControllerSetField, type RentalFieldDto,
  chSalaryCertificateControllerGet, chSalaryCertificateControllerSetNGre, commuteControllerGet, commuteControllerPut, taxEstimateControllerPreview,
  type EstimatePreviewDto, type TaxEstimateDto,
} from '@steuereule/api-client'
import { asCents, centsFromEuro, euroFromCents, formatEur, previewDifference } from '@steuereule/core'
import type { Tr } from './reviewTopics'

export type Change =
  | { person: 'A'; key: 'rent'; propertyId: string; before: RentalFieldDto; after: number }
  | { person: 'A' | 'B'; key: 'included'; before: boolean | null; after: boolean }
  | { person: 'A' | 'B'; key: 'travelDays' | 'secondTravelDays'; before: number | null; after: number }
export type Decision = { id: string; label: string; before: string; after: string; change: Change | null; revision: string | null }
export type Preview = { result: TaxEstimateDto; revision: string; change: Change }

export class StaleReview extends Error {}
const revisionKey = 'x-case-revision'

export async function previewChange(year: number, change: Change, signal: AbortSignal): Promise<Preview> {
  const request: EstimatePreviewDto = change.key === 'rent'
    ? { person: 'A', propertyId: change.propertyId, annualRent: change.after }
    : change.key === 'included'
      ? { person: change.person, included: change.after }
      : { person: change.person, travelDays: change.after, secondWay: change.key === 'secondTravelDays' }
  const response = await taxEstimateControllerPreview(year, request, { signal })
  const revision = response.headers.get(revisionKey)
  if (!revision) throw new StaleReview()
  return { result: response.data, revision, change }
}

/** Re-read the complete form, and pin the subsequent write to the snapshot the user saw. */
export async function writeChange(year: number, change: Change, revision: string, undo: boolean) {
  const options = { headers: { [revisionKey]: revision } }
  const person = { person: change.person }
  if (change.key === 'rent') {
    const current = await rentalControllerGet(year)
    const field = current.data.properties.find(p => p.id === change.propertyId)?.mieteinnahmen
    const replacement = { kind: 'erfasst', value: change.after } as const
    const expected = undo ? replacement : change.before
    if (current.headers.get(revisionKey) !== revision || field?.kind !== expected.kind || field.value !== expected.value) throw new StaleReview()
    const result = await rentalControllerSetField(year, change.propertyId, 'mieteinnahmen', undo ? change.before : replacement, options)
    return result.headers.get(revisionKey)
  }
  if (change.key === 'included') {
    const current = await chSalaryCertificateControllerGet(year, person)
    if (current.headers.get(revisionKey) !== revision || current.data.nGre.familienzulagenImBruttolohn !== (undo ? change.after : change.before)) throw new StaleReview()
    const response = await chSalaryCertificateControllerSetNGre(year, { familienzulagenImBruttolohn: undo ? change.before : change.after }, person, options)
    return response.headers.get(revisionKey)
  }
  const expected = undo ? change.after : change.before
  const next = undo ? change.before : change.after
  const current = await commuteControllerGet(year, person)
  const inputs = current.data.inputs
  if (current.headers.get(revisionKey) !== revision || !inputs || (inputs[change.key] ?? null) !== expected) throw new StaleReview()
  const response = await commuteControllerPut(year, { ...inputs, [change.key]: next }, person, options)
  return response.headers.get(revisionKey)
}

export function previewDelta(tr: Tr, before: TaxEstimateDto | null, after: TaxEstimateDto) {
  if (!before?.result || !after.result) return ''
  const rangeInCents = (range: { from: number; to: number }) =>
    ({ from: centsFromEuro(range.from), to: centsFromEuro(range.to) })
  const diff = previewDifference(rangeInCents(before.result), rangeInCents(after.result))
  if ([before.result, after.result].some(range => range.from < 0 && range.to > 0)) return ''
  if (diff === 0) return tr('cockpit.reading.equal')
  return tr(diff > 0 ? 'cockpit.reading.deltaUp' : 'cockpit.reading.deltaDown', { amount: formatEur(euroFromCents(asCents(Math.abs(diff)))) })
}
