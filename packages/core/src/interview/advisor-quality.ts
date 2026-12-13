import type { AdvisorMessageMeta, CaseDigest } from './advisor-types'
import { HOUSEHOLD_DECISIONS } from './advisor-sources'
import { SWISS_RETURN_RULE } from '../math/tax-parameters'
import { ADVICE_SOURCES as sources, officeEvidence, reviewedYear } from './advisor-evidence'

function reply(...lines: string[]): { replyText: string; meta: AdvisorMessageMeta } {
  return { replyText: lines.filter(Boolean).join('\n\n'), meta: { choices: [] } }
}

/** At most one lead. An old amount is a reason to ask, never an input for this year. */
export function describeAdviceLead(digest: CaseDigest): string[] {
  const { catalogExpenses: costs, commuteAndWorkdays: work } = digest
  if (costs.hasTraining && costs.trainingCostsEur == null)
    return ['Offene Fortbildung: Frage nach selbst getragenen Kosten nach Erstattungen, einschließlich Fahrt und Material.']
  if ((digest.priorYearComparison?.donationsEur ?? 0) > 0 && costs.donationsEur === null)
    return ['Vorjahr mit Spenden: Frage nach neuen Spenden und Nachweisen. Keinen Vorjahreswert übernehmen.']
  if (work.homeOfficeDays === null && work.homeOfficeAnswer && work.homeOfficeAnswer !== 'Nie')
    return ['Frage nach tatsächlichen Homeoffice-Tagen. Eine geschätzte Häufigkeit rechtfertigt keinen Eintrag.']
  return []
}

// Distinguish the requested tax year from years in facts, amounts, dates and citations.
function requestedYears(message: string): number[] {
  const years = new Set<number>()
  for (const match of message.matchAll(/\b(?:19|20)\d{2}\b/g)) {
    const before = message.slice(Math.max(0, match.index - 40), match.index).trimEnd()
    const after = message.slice(match.index + 4, match.index + 32).trimStart()
    if (/(?:seit|Baujahr|geboren|gekauft|erbaut|gegründet|Urteil vom|\d\.|€|EUR)$/i.test(before)) continue
    if (/^(?:€|Euro|EUR|im Monat|monatlich|brutto|netto|CHF|km|Tage)/i.test(after)) continue
    if (!before || /(?:jahr|veranlagungszeitraum|erklärung|für|in|aus|im|von|bis|oder|und|gegenüber|pauschale|homeoffice|grenzgänger|schweiz|absetzen|steuer|[,/–-])$/i.test(before) ||
      /^(?:eintragen|übernehmen|absetzen|für|galt|oder|und|bis|[?])/i.test(after) || after === '') years.add(Number(match[0]))
  }
  return [...years]
}

const OFFICE = /home[- ]?office|tagespauschale|arbeitszimmer/i
const TREATY = /grenzgänger|nichtrückkehr|Art\.? 15a/i
const HOUSEHOLD = /stellplatz|parkplatz|garage|familienheimfahrt|doppelte haushalt|zweitwohnung|VI R 4\/23|VIII R 15\/24/i
const ENTRY = /eintrag|übernimm|übernehm|speicher|einsetz|erfass/i

/** Routing can stop unsafe or ambiguous turns, but does not calculate or draft. */
export function reviewAdvisorQuestion(message: string, digest: CaseDigest) {
  if (/selbstanzeige|steuerstrafverfahren|steuerfahndung|durchsuchungsbeschluss/i.test(message))
    return reply('Bitte lass das zeitnah durch eine Steuerkanzlei mit Erfahrung im Steuerstrafrecht prüfen. Ich erstelle dafür keinen Entwurf. Sichere Schreiben, Fristen und die betroffenen Jahre.')
  if (![OFFICE, TREATY, HOUSEHOLD, ENTRY, /BFH|BVerfG|EuGH|BMF[- ]?Schreiben|\bDBA\b|Steuerjahr/i].some(pattern => pattern.test(message))) return null
  const years = requestedYears(message)
  if (years.length > 1) return reply('Die Rechtslage kann sich zwischen den Jahren ändern. Welches Steuerjahr sollen wir zuerst prüfen?')
  const year = years[0] ?? digest.taxYear
  if (year !== digest.taxYear && ENTRY.test(message))
    return reply('Du bearbeitest ' + digest.taxYear + '. Bitte wechsle für diesen Eintrag zuerst zu ' + year + '.')
  if (years.length && !reviewedYear(year)) return reply('Für ' + year + ' fehlt mir eine geprüfte Fassung. Bitte lass die damalige Rechtslage fachlich prüfen.')
  return null
}

// Only elliptical questions may inherit a topic. Stop at an unrelated user turn.
function numericFollowUp(message: string): boolean {
  const question = message.trim().replace(/^(?:und|auch) /i, '')
    .replace(/^(?:wie (?:war|ist|wäre) (?:das|es)|was (?:ist|wäre)|gilt das) /i, '')
  return /^(?:(?:bei|für|in|im) )?\d{1,4}(?: (?:Tagen?|Arbeitstagen?|Nächten))?[?.!]?$/i.test(question)
}

/** Only catalog data enters the turn context. Never copy user text or infer days from it. */
export function describeReviewedEvidence(message: string, caseYear: number, priorMessages: readonly string[] = []): string[] {
  let topic = message
  let year = requestedYears(message)[0]
  const recent = priorMessages.slice(-3)
  for (let index = recent.length - 1; index >= 0; index--) {
    if (!numericFollowUp(topic)) break
    topic = recent[index]!
    year ??= requestedYears(topic)[0]
  }
  year ??= caseYear
  const lines: string[] = []
  if (OFFICE.test(topic) && reviewedYear(year)) {
    lines.push('Geprüfte Teilfrage Homeoffice. Nutze die Fallangaben und die Simulation für die persönliche Wirkung. Aufwand und Erstattung trennen.', JSON.stringify(officeEvidence(year)))
  }
  if (HOUSEHOLD.test(topic)) lines.push('BFH-Fundstellen zur doppelten Haushaltsführung. Übertragbarkeit und Folgerecht prüfen.', JSON.stringify(HOUSEHOLD_DECISIONS))
  if (TREATY.test(topic)) {
    lines.push('Zuerst Wohnstaat und Arbeitsstaat klären. Nur für Deutschland–Schweiz Art. 15a prüfen. Zeitraum, Beschäftigungsumfang und berufliche Nichtrückkehrtage belegen.', sources.treaty)
    if (year >= SWISS_RETURN_RULE.from && reviewedYear(year)) lines.push('Zusätzlich tatsächliche Hin- und Rückfahrten im Verhältnis zu vereinbarten Arbeitstagen prüfen. Mindestanteil ' + SWISS_RETURN_RULE.minimumShare * 100 + ' %.', sources.treaty2026)
  }
  if (lines.length && year !== caseYear) lines.unshift('Abweichendes Fragejahr ' + year + '. Keine Fallwerte übertragen oder im geöffneten Jahr ändern.')
  return lines
}