import type { AdvisorMessageMeta, CaseDigest } from './advisor-types'
import { homeOfficeAllowance } from '../engine/tax-estimate'
import { ADVICE_SOURCES as sources, adviceConflicts, officeEvidence, reviewedYear, type AdviceYear } from './advisor-evidence'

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

function office(message: string, year: AdviceYear) {
  const ref = officeEvidence(year)
  const days = message.match(/\b(\d{1,3})\s+(?:Homeoffice[- ]?)?Tage[n]?\b/i)
  const count = days ? Number(days[1]) : null
  const scenario = count !== null && count <= (year % 4 === 0 ? 366 : 365) &&
    !/pro (Woche|Monat)|je (Woche|Monat)|Urlaub|Büro|krank|bis |–|mehr als|weniger als|[.,]\d|-\d|\d+\s+Tage.*\d+\s+Tage/i.test(message)
  return reply(
    year + ' · ' + ref.norm + ' · ' + ref.daily + ' € je begünstigtem Tag, höchstens ' + ref.maximum + ' € im Jahr.',
    scenario ? 'Falls alle ' + count + ' Tage die Voraussetzungen erfüllen, sind das ' + homeOfficeAllowance(year, count) + ' € Aufwand. Die Erstattung hängt von der gesamten Erklärung ab.' : 'Wie viele Tage im Jahr erfüllen diese Voraussetzungen?',
    ref.test,
    'Bei Anstellung auch Arbeitsmittel und Fahrtkosten prüfen. Erst Werbungskosten über dem Arbeitnehmer-Pauschbetrag von ' + ref.employee + ' € bringen hier einen zusätzlichen Abzug (§ 9a EStG).',
    ref.law, ref.employeeLaw, ref.guidance ?? '',
  )
}

function judgment(message: string) {
  if (/stellplatz|parkplatz|garage/i.test(message) && /doppelte.*haushalt|zweitwohnung/i.test(message))
    return reply('BFH, 20.11.2025, VI R 4/23 · Bei beruflicher doppelter Haushaltsführung eines Arbeitnehmers kann ein notwendiger Stellplatz zusätzlich zu den begrenzten Unterkunftskosten abziehbar sein.',
      'Warum war der Stellplatz notwendig und welche Kosten sind separat nachweisbar? Bitte noch nicht zur Unterkunftsmiete addieren.', sources.parking)
  if (/familienheimfahrt/i.test(message) && /selbstständig|selbständig|freiberuf|betrieblich/i.test(message))
    return reply('BFH, 19.05.2026, VIII R 15/24 · Bei betrieblicher doppelter Haushaltsführung gelten auch für Selbständige Beschränkungen für Familienheimfahrten.',
      'Wie viele Heimfahrten je Woche gab es und welches Verkehrsmittel hast du genutzt? Tatsächliche Kosten nicht pauschal übernehmen.', sources.familyTrips)
  return null
}

/** Actionless answers before model selection. Ordinary data entry stays on the draft path. */
export function reviewAdvisorQuestion(message: string, digest: CaseDigest) {
  if (/selbstanzeige|steuerstrafverfahren|steuerfahndung|durchsuchungsbeschluss/i.test(message))
    return reply('Bitte lass das zeitnah durch eine Steuerkanzlei mit Erfahrung im Steuerstrafrecht prüfen. Ich erstelle dafür keinen Entwurf. Sichere Schreiben, Fristen und die betroffenen Jahre.')
  const years = [...new Set(message.match(/\b(?:19|20)\d{2}\b(?!\s*(?:€|Euro|EUR))/gi) ?? [])]
  const year = years.length === 1 ? Number(years[0]) : digest.taxYear
  if (reviewedYear(digest.taxYear)) {
    const issues = adviceConflicts(digest.taxYear)
    if (issues.length) return reply('Abweichung zwischen Prüfreferenz und Rechner für ' + digest.taxYear + ' bei ' + issues.join(', ') + '. Bitte vor einer Übernahme fachlich prüfen lassen.')
  }
  const law = /BFH|BVerfG|EuGH|BMF[- ]?Schreiben|\bDBA\b|Gerichtsurteil|Rechtsprechung/i.test(message)
  const home = /home[- ]?office|tagespauschale/i.test(message) && /pauschale|absetzen|abziehbar|wie viel|wieviel|berechne|galt/i.test(message)
  const treaty = /grenzgänger|nichtrückkehr|Art\.?\s*15a/i.test(message) && /status|gelte|bin ich|regel|grenze|verlier|Art\.?\s*15a/i.test(message)
  if (!law && !home && !treaty) return judgment(message)
  // Keep the existing personal comparison and draft dialogue for general questions.
  if (!law && !treaty && years.length === 0 && !/\d+\s+(?:Homeoffice[- ]?)?Tage/i.test(message)) return null
  if (years.length > 1) return reply('Die Rechtslage kann sich zwischen den Jahren ändern. Welches Steuerjahr sollen wir zuerst prüfen?')
  if (!reviewedYear(year)) return reply('Für ' + year + ' fehlt mir eine geprüfte Fassung. Bitte lass die damalige Rechtslage fachlich prüfen.')
  if (year !== digest.taxYear && /eintragen|übernimm|speichern|einsetzen/i.test(message))
    return reply('Du bearbeitest ' + digest.taxYear + '. Bitte wechsle für diesen Eintrag zuerst zu ' + year + '.')
  if (/neueste|aktuellste|alle Urteile|anhängig/i.test(message))
    return reply('Eine vollständige aktuelle Recherche kann ich hier nicht bestätigen. Welche Fundstelle und welches Steuerjahr sollen geprüft werden?')
  const decision = judgment(message)
  const citation = message.match(/\b[IVX]+\s+[A-Z]+\s+\d+\s*\/\s*\d+/i)?.[0]
  if (decision && !/BVerfG|EuGH|BMF|DBA/i.test(message) && (!citation || decision.replyText.includes(citation))) return decision
  if (treaty && (/schweiz|basel|zürich|\bCH\b/i.test(message) || (digest.crossBorder.isCrossBorderCh && !/frankreich|österreich|luxemburg/i.test(message)))) {
    if (year !== 2026) return reply('Für ' + year + ' muss Art. 15a DBA Deutschland–Schweiz in der damals geltenden Fassung geprüft werden. Die neue Rückkehrquote lässt sich nicht zurückübertragen.', sources.treaty)
    return reply('Art. 15a DBA Deutschland–Schweiz 2026 · Für regelmäßige Rückkehr sind Hin- und Rückfahrten an mindestens 20 % der vereinbarten Arbeitstage zu prüfen. Die Grenze von 60 beruflichen Nichtrückkehrtagen bei ganzjähriger Vollzeit reicht allein nicht für eine Entscheidung.',
      'Wo wohnst und arbeitest du, in welchem Zeitraum und mit welchem Beschäftigungsumfang? Danach brauchen wir vereinbarte Arbeitstage, tatsächliche Hin- und Rückfahrten und die Bescheinigung über berufliche Nichtrückkehrtage.', sources.treaty2026)
  }
  if (treaty) return reply('In welchen Staaten wohnst und arbeitest du? Die Grenzen für die Rückkehr hängen vom konkreten Abkommen und vom Zeitraum ab.')
  if (home && (!law || (/BMF/i.test(message) && year >= 2023 && !/\d{1,2}\.\d{1,2}\./.test(message)))) return office(message, year)
  return reply('Für diese Frage ist die Anwendbarkeit noch offen. Bitte nenne die beteiligten Staaten oder die genaue Fundstelle und den Sachverhalt. Ohne geprüfte Grundlage gebe ich keine Eintragungsempfehlung.')
}
