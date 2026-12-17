import { documentFieldCents, euroFromCents, floorToUnit, formatEur, majorText, WHOLE_EURO, yearChoiceQuestion, type AdvisorTurnRequest } from '@steuereule/core'
import { currencyCount, hasNonEuroCurrency, invoiceMoney } from '@steuereule/core/invoices'
import { checkStageValue, type StageValueCheck } from '../advisor-safety.js'

type Source = Pick<AdvisorTurnRequest, 'message' | 'history' | 'digest'>
const donation = /spend(?:e|en|ete|et)/i
const course = /fortbildung|weiterbildung|kursgebühr/i

/** Only a direct confirmation may refer back to the two amounts of the year question. */
function confirmedYearLine({ message, history, digest }: Source): string | null {
  const previous = history?.at(-2)
  const question = history?.at(-1)
  if (previous?.role !== 'user' || question?.role !== 'assistant' || question.content.trim() !== yearChoiceQuestion(digest.taxYear)) return null
  if (!/\b(?:nur|ausschließlich)\b/i.test(message) || !/aktiv|geöffnet/i.test(message)) return null
  const lines = previous.content.split(/(?<!\d)[.,]|[.,](?!\d)|[;!?\n]/).filter(line => currencyCount(line) > 0)
  if (lines.length !== 2 || !donation.test(previous.content) || course.test(previous.content)) return null
  const years = lines.map(line => line.match(/\b20\d{2}\b/g))
  if (years.some(list => list?.length !== 1) || years[0]![0] === years[1]![0]) return null
  const active = lines.find((_, i) => years[i]![0] === String(digest.taxYear))
  if (!active || /lohn|miete|versicherung|abzug|betreuung|beitrag|kosten|einnahme/i.test(active)) return null
  return donation.test(active) || /waren es|sind es/i.test(active) ? active : null
}

function expenseSource(request: Source, name: string) {
  const { message, digest } = request
  const gift = name === 'spenden-betrag'
  if (!gift && name !== 'fortbildung-kosten') return null
  if (!(gift ? donation : course).test(message) || (gift ? course : donation).test(message)) return null
  if (message.match(/\b20\d{2}\b/g)?.some(year => Number(year) !== digest.taxYear)) return null
  const line = gift && currencyCount(message) === 0 ? confirmedYearLine(request) : message
  if (!line || currencyCount(line) !== 1 || hasNonEuroCurrency(line)) return null
  // A subsidised cost, an increment or a shared amount is not a stated annual total.
  if (/erstatt|zuschuss|anteil|zusätzlich|weitere|monatlich|abzüglich|pro monat|aufteil|zzgl/i.test(line.replace(/\bkeine?[nm]? (?:erstattung|zuschuss)/gi, ''))) return null
  const parsed = invoiceMoney(line)
  return parsed.kind === 'exact' && 'cent' in parsed.amount && parsed.amount.cent > 0 ? parsed.amount.cent : null
}

/** The model may already have dropped the cents. Restore only a provable rounding step, never a different amount. */
export function checkProposalValue(request: Source, screen: string, field: string, raw: string): { check: StageValueCheck; note?: string } {
  const check = checkStageValue(screen, field, raw)
  if (!check.ok || screen !== 'interview' || check.value === 'spaeter') return { check }
  const source = expenseSource(request, field)
  if (source === null) return { check }
  const target = documentFieldCents('interview', field, source)
  const value = majorText(target)
  if (check.value !== value && check.value !== majorText(floorToUnit(source, WHOLE_EURO))) {
    return { check: { ok: false, error: 'AMOUNT_MISMATCH: Der genannte Betrag passt nicht zum Entwurf. Bitte prüfe Steuerjahr und Eigenanteil vor einem neuen Vorschlag.' } }
  }
  if (source === target) return { check }
  return {
    check: checkStageValue(screen, field, value),
    note: 'Für das Formular wird der Betrag von ' + formatEur(euroFromCents(source)) + ' auf ' + formatEur(euroFromCents(target)) + ' aufgerundet.',
  }
}
