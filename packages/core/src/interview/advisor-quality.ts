import { benefitEnquiry, excludesOfficeAllowance, BENEFIT, ENTRY } from './advisor-request'
import type { AdvisorMessageMeta, CaseDigest } from './advisor-types'
import { HOUSEHOLD_DECISIONS } from './advisor-sources'
import { CROSS_BORDER_NON_RETURN_DAYS } from '../domains/cross-border'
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
  if (work.claimHomeOffice !== false && work.homeOfficeDays === null && work.homeOfficeAnswer && work.homeOfficeAnswer !== 'Nie')
    return ['Frage nach tatsächlichen Homeoffice-Tagen. Eine geschätzte Häufigkeit rechtfertigt keinen Eintrag.']
  return []
}

// Distinguish the requested tax year from years in facts, amounts, dates and citations.
function requestedYears(message: string, caseYear: number): number[] {
  const years = new Set<number>()
  for (const match of message.matchAll(/\b(?:19|20)\d{2}\b/g)) {
    const before = message.slice(Math.max(0, match.index - 40), match.index).trimEnd()
    const after = message.slice(match.index + 4, match.index + 32).trimStart()
    if (/(?:seit|Baujahr|geboren|gekauft|erbaut|gegründet|Urteil vom|\d\.|€|EUR)$/i.test(before)) continue
    if (/^(?:€|Euro|EUR|im Monat|monatlich|brutto|netto|CHF|km|Tage)/i.test(after)) continue
    if (!before || /(?:jahr|veranlagungszeitraum|erklärung|für|in|aus|im|von|bis|oder|und|gegenüber|pauschale|homeoffice|grenzgänger|schweiz|absetzen|steuer|[,/–-])$/i.test(before) ||
      /^(?:eintragen|übernehmen|absetzen|für|galt|oder|und|bis|[?])/i.test(after) || after === '') years.add(Number(match[0]))
  }
  // Multi-year source material may explicitly limit the task to the open file.
  const activeOnly = /\b(?:nur|ausschließlich)\s+(?:das|im|für das)\s+(?:aktiven?|geöffneten?|aktuellen?)\s+(?:Steuer)?jahr\b/i.test(message)
  const conflicting = /\b(?:in|für)\s+beiden?\s+(?:Steuer)?jahren?\s+(?:eintragen|übernehmen|speichern|erfassen)\b/i.test(message)
  if (activeOnly && !conflicting && years.size > 1 && years.has(caseYear)) return [caseYear]
  return [...years]
}

/** The reply and the year-specific link must agree even before a business profile exists. */
export function bookingRequest(message: string, caseYear: number): 'current' | 'different' | null {
  const book = /\b(?:buchungssatz|buchhaltung|geschäftsbeleg|betriebsausgaben?|betriebseinnahmen?|jahresumsatz)\b/i.test(message)
  const receipt = /rechnung|beleg|geschäftskonto|büromaterial|eür\b/i.test(message)
  if (!(book || receipt) || !/\b(?:buch(?:e|en|t|ung|ungen|ungssatz|haltung)|verbuch(?:e|en|t|ung)|einbuchen)\b/i.test(message)) return null
  return requestedYears(message, caseYear).some(year => year !== caseYear) ? 'different' : 'current'
}

const OFFICE = /home[- ]?office|tagespauschale|arbeitszimmer/i
const TREATY = /grenzgänger|nichtrückkehr|Art\.? 15a/i
const HOUSEHOLD = /stellplatz|parkplatz|garage|familienheimfahrt|doppelte haushalt|zweitwohnung|VI R 4\/23|VIII R 15\/24/i

export function allowsAdvisorSuggestion(suggestion: string, message: string, digest: CaseDigest): boolean {
  if (!OFFICE.test(suggestion)) return true
  if (excludesOfficeAllowance(message)) return false
  // The saved waiver is A's. It cannot settle an explicitly separate decision for B.
  return digest.commuteAndWorkdays.claimHomeOffice !== false || /\bPerson B\b/i.test(suggestion)
}

export function advisorChoices(choices: readonly string[], message: string, digest: CaseDigest): readonly string[] {
  return choices.filter(choice => allowsAdvisorSuggestion(choice, message, digest))
}

function benefitQuestions(person: string, message: string) {
  const who = 'Person ' + person
  return reply(
    'Für das Krankentaggeld von ' + who + ' brauche ich die Taggeldabrechnung und die Lohnabrechnung für denselben Zeitraum. Wer hat wie viel in welcher Währung ausgezahlt?',
    'Falls es einen Schweizer Lohnausweis gibt, ist die Zahlung im Bruttolohn unter Ziffer 8 enthalten? Bitte prüfe auch im Vertrag oder in der Police, ob ' + who + ' selbst einen Anspruch gegen die Versicherung hatte oder der Arbeitgeber den Lohn fortgezahlt hat.',
    'Ich habe nichts eingetragen.' + (excludesOfficeAllowance(message) ? ' Einen Homeoffice-Abzug habe ich nicht vorbereitet.' : ''),
  )
}

/** The local rules cannot infer a taxing state from a count, residence or
 * home-office days. Ask about the status before any incidental expense. */
export function clarifySwissStatus({ message }: { message: string }) {
  if (/quellensteuer/i.test(message) && /schweiz|chf/i.test(message) && /anrechn|versteuer|angerechnet/i.test(message) && !/rückkehr|grenzgängerstatus|übernacht|wo (?:be|ver)steuer|gelte ich|bin ich/i.test(message)) {
    return reply('Für die Anrechnung der Schweizer Quellensteuer brauche ich den Betrag aus Ziffer 12 des Lohnausweises. Ist das der genannte Betrag und für welchen Zeitraum gilt er?')
  }
  if (!/nichtrückkehr|grenzgängerstatus/i.test(message) &&
      !(/grenzgänger|schweiz|Art\.? 15a/i.test(message) && /bin ich|gelte ich|bleibe ich|besteuer|versteuer|rückkehr|übernacht|status/i.test(message))) return null
  return reply('Der Wohnsitz allein klärt das Besteuerungsland nicht. Wo wohnst du und an welchen Arbeitsorten warst du tätig? Für welchen Zeitraum und wie viele vereinbarte Arbeitstage pro Woche?',
    'An welchen Tagen bist du beruflich bedingt nicht zurückgekehrt? Bitte trenne die Gründe und Nachweise dafür von privaten Übernachtungen und ganzen Homeoffice-Tagen.')
}

/** Routing can stop unsafe or ambiguous turns, but does not calculate or draft. */
export function reviewAdvisorQuestion(message: string, digest: CaseDigest) {
  if (/selbstanzeige|steuerstrafverfahren|steuerfahndung|durchsuchungsbeschluss/i.test(message))
    return reply('Bitte lass das zeitnah durch eine Steuerkanzlei mit Erfahrung im Steuerstrafrecht prüfen. Ich erstelle dafür keinen Entwurf. Sichere Schreiben, Fristen und die betroffenen Jahre.')
  // Do not guess missing money when a slash-separated list resembles a tax number or a phone.
  if (/[/\d]\[(?:STEUERNR|KONTAKT|STEUER-ID)-GESCHÜTZT\]|\[(?:STEUERNR|KONTAKT|STEUER-ID)-GESCHÜTZT\]\//.test(message)
      && /Lohnausweis|Brutto|Betreuung|CHF|Lohnsteuer/i.test(message)) {
    return reply('In der Betragsreihe wurden Zahlen zum Datenschutz verdeckt. Kannst du für ' + digest.taxYear + ' je Person die verdeckten Werte einzeln mit Feldnamen und Währung angeben? Zum Beispiel „Person B, AHV 5100 CHF, Netto 84000 CHF“. Lass Kennungen weg.')
  }
  const otherBook = bookingRequest(message, digest.taxYear) === 'different'
  if (!otherBook && ![OFFICE, TREATY, HOUSEHOLD, ENTRY, BENEFIT, /BFH|BVerfG|EuGH|BMF[- ]?Schreiben|\bDBA\b|Steuerjahr/i].some(pattern => pattern.test(message))) return null
  const years = requestedYears(message, digest.taxYear)
  if (years.length > 1) return reply(yearChoiceQuestion(digest.taxYear))
  const year = years[0] ?? digest.taxYear
  if (year !== digest.taxYear && (otherBook || ENTRY.test(message)))
    return reply('Du bearbeitest ' + digest.taxYear + '. Bitte wechsle für diesen Eintrag zuerst zu ' + year + '.')
  if (years.length && !reviewedYear(year)) return reply('Für ' + year + ' fehlt mir eine geprüfte Fassung. Bitte lass die damalige Rechtslage fachlich prüfen.')
  const recipient = benefitEnquiry(message)
  return recipient ? benefitQuestions(recipient, message) : null
}

export function yearChoiceQuestion(taxYear: number): string {
  return `Geöffnet ist ${taxYear}. Sollen wir zuerst nur dieses Steuerjahr prüfen und die anderen Jahre getrennt bearbeiten?`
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
  let year = requestedYears(message, caseYear)[0]
  const recent = priorMessages.slice(-3)
  for (let index = recent.length - 1; index >= 0; index--) {
    if (!numericFollowUp(topic)) break
    topic = recent[index]!
    year ??= requestedYears(topic, caseYear)[0]
  }
  year ??= caseYear
  const lines: string[] = []
  if (OFFICE.test(topic) && !excludesOfficeAllowance(topic) && reviewedYear(year)) {
    lines.push('Geprüfte Teilfrage Homeoffice. Nutze die Fallangaben und die Simulation für die persönliche Wirkung. Aufwand und Erstattung trennen.', JSON.stringify(officeEvidence(year)))
  }
  if (HOUSEHOLD.test(topic)) lines.push('BFH-Fundstellen zur doppelten Haushaltsführung. Übertragbarkeit und Folgerecht prüfen.', JSON.stringify(HOUSEHOLD_DECISIONS))
  if (TREATY.test(topic) || /schweizer(?:ische[nr]?)?\s+(?:arbeitgeber|quellensteuer)|arbeite(?:n|t|st)?\s+in der schweiz/i.test(topic)) {
    lines.push('Zuerst Wohnstaat und Arbeitsstaat klären. Nur für Deutschland–Schweiz Art. 15a prüfen. Entscheidend ist die regelmäßige Rückkehr. Keine feste Grenzzone oder ausnahmslos tägliche Heimfahrt voraussetzen. [estg-19] belegt nur die Lohnart. Für das Besteuerungsrecht Art. 15a DBA nennen, ohne Verweis auf § 19. Verwende für die Angaben die Bezeichnungen Tätigkeit und Arbeitsland, keine internen Feldnamen. Zeitraum, Arbeitsorte, Beschäftigungsumfang und berufliche Gründe mit Nachweisen klären. Private Übernachtungen und volle Homeoffice-Tage getrennt erfassen. Vorher kein Besteuerungsland vorschlagen.', sources.treaty)
    if (year >= SWISS_RETURN_RULE.from && reviewedYear(year)) lines.push('Zusätzlich tatsächliche Hin- und Rückfahrten im Verhältnis zu vereinbarten Arbeitstagen prüfen. Mindestanteil ' + SWISS_RETURN_RULE.minimumShare * 100 + ' %.', sources.treaty2026)
  }
  if (lines.length && year !== caseYear) lines.unshift('Abweichendes Fragejahr ' + year + '. Keine Fallwerte übertragen oder im geöffneten Jahr ändern.')
  return lines
}

// Only infer a period from an unambiguous range of *whole* calendar months.
// Partial weeks, part-time contracts and multiple jobs need a separate check.
function fullMonthsOfEmployment(text: string, year: number): number | null {
  if (!/\bvollzeit\b/i.test(text) || /teilzeit|mehrere|wechsel|unterbrech|weiterer arbeitgeber/i.test(text)) return null
  const ranges = [...text.matchAll(/\b1\.\s*([a-zä]+)\s+bis\s+(\d{1,2})\.\s*([a-zä]+)\s+(\d{4})\b/gi)]
  if (ranges.length !== 1) return null
  const [, start, day, end, statedYear] = ranges[0]!
  if (Number(statedYear) !== year) return null
  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1).toLocaleString('de-DE', { month: 'long' }).toLowerCase())
  const first = months.indexOf(start!.toLowerCase())
  const last = months.indexOf(end!.toLowerCase())
  if (first < 0 || last < first || Number(day) !== new Date(year, last + 1, 0).getDate()) return null
  return last - first + 1
}

/** A read-only review of the two employment choices. Neither proves treaty eligibility. */
export function reviewSwissEmployment(message: string, year: number) {
  if (!reviewedYear(year) || year >= SWISS_RETURN_RULE.from || !/nichtrückkehr|grenzgängerstatus/i.test(message)) return null
  if (!/entwurf|entwürfe|vorschlag|vorschläge|karte/i.test(message) || !/stimmt|richtig|korrekt|passt|prüf/i.test(message)) return null
  if (/\btrag(?:e|en)?\b|änder|korrigier|eintrag|übernimm|übernehmen|speicher|lösch|verwirf|neuen entwurf|person b|meine frau|mein mann|nicht angestellt|nicht (?:in der|in die) schweiz/i.test(message)) return null
  if (requestedYears(message, year).some(requested => requested !== year)) return null
  const months = fullMonthsOfEmployment(message, year)
  const perMonth = CROSS_BORDER_NON_RETURN_DAYS / 12
  const days = [...message.matchAll(/(?:^|\s)([1-9]\d{0,2})\s+(?:dokumentierte\s+)?berufliche\s+nichtrückkehrtage\b/gi)]
  const count = days.length === 1 ? Number(days[0]![1]) : null
  const comparison = count !== null && count > 1 && months !== null && count <= months * 31
    ? ` Die genannten ${count} beruflichen Nichtrückkehrtage ${count > months * perMonth ? 'überschreiten diese Grenze, wenn sie anerkannt werden. Dann ist die Grenzgängerregelung nicht anwendbar' : 'überschreiten diese Grenze nicht'}.`
    : ''
  const period = months === null
    ? 'Bei unterjähriger Beschäftigung ist die Jahresgrenze anteilig zu kürzen. Prüfe dafür die genauen Beschäftigungszeiten und den Beschäftigungsumfang.'
    : `Bei ${months} vollen Monaten in Vollzeit liegt die anteilige Grenze bei ${months * perMonth} Tagen (${perMonth} je Monat). Bei genau dieser Zahl ist die Grenze noch eingehalten.${comparison}`
  return reply(
    'Die Angaben „Angestellt“ und „Ja, in die Schweiz“ beschreiben deine Beschäftigung. Wenn beide Angaben stimmen, kannst du sie übernehmen. Wo der Lohn zu versteuern ist, bleibt noch offen.',
    'Prüfe vor der Steuerzuordnung die beruflichen Nichtrückkehrtage nach Art. 15a DBA Deutschland–Schweiz. ' + period,
    'Gleiche die Tage mit deinem Kalender und der Arbeitgeberbescheinigung Gre-3 ab. Private Übernachtungen und ganze Homeoffice-Tage zählen dafür nicht mit. Prüfe anschließend Lohn und Quellensteuer am Schweizer Lohnausweis. Ich habe nichts geändert.',
  )
}
