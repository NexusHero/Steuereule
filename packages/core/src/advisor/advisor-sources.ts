// The legal sources the owl cites: one plain-language summary per norm, with its link and the date
// it was last checked against the wording of the law.
import { formatEur } from '../common/format'
import { ADVICE_PERIODS, CHILDCARE_DEDUCTION_STEPS, RULE_CHANGE_YEARS, valueForYear } from '../math/tax-parameters'
import { ADVICE_SOURCES } from './advisor-evidence'
import type { OwlSourceId } from '../interview/owl-mode'

/**
 * When the summaries below were last read against the wording on gesetze-im-internet.de. The
 * nightly law watch (apps/api/scripts/check-law-changes.ts) notices when one of these norms changes.
 */
export const LEGAL_SOURCES_CHECKED_ON = '13.11.2026'
/** Only the N-Gre instructions were checked again at this date. */
export const N_GRE_SOURCES_CHECKED_ON = '15.12.2026'

export interface AdvisorLegalSource {
  readonly validFrom?: number
  readonly validTo?: number
  readonly evidenceParagraph?: string
  readonly sourceId: OwlSourceId
  readonly paragraph: string
  readonly title: string
  readonly summary: string
  readonly legalStatusDate: string
  readonly url: string
}

export const ADVISOR_LEGAL_SOURCES: Readonly<Record<OwlSourceId, AdvisorLegalSource>> = {
  'estg-4-5-6b': {
    sourceId: 'estg-4-5-6b',
    validFrom: ADVICE_PERIODS.officeDailyFrom,
    paragraph: '§ 4 Abs. 5 Nr. 6b EStG',
    title: 'Arbeitszimmer und Jahrespauschale',
    summary: 'Bildet das häusliche Arbeitszimmer den Mittelpunkt der gesamten betrieblichen und beruflichen Tätigkeit, kannst du die anteiligen tatsächlichen Kosten oder die Jahrespauschale von 1.260 € ansetzen. Für jeden vollen Monat ohne die Voraussetzungen entfällt ein Zwölftel der Pauschale.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-4-4': {
    sourceId: 'estg-4-4',
    paragraph: '§ 4 Abs. 4 EStG',
    title: 'Betriebsausgaben',
    summary: 'Aufwendungen, die durch den Betrieb veranlasst sind, sind Betriebsausgaben. Besondere Abzugsbeschränkungen bleiben zu prüfen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-11-1': {
    sourceId: 'estg-11-1',
    paragraph: '§ 11 Abs. 1 EStG',
    title: 'Zeitpunkt des Zuflusses',
    summary: 'Bei der EÜR zählt grundsätzlich das Jahr des Zahlungseingangs. Für regelmäßig wiederkehrende Einnahmen kurz um den Jahreswechsel gelten besondere Regeln.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__11.html',
  },
  'estg-2': {
    sourceId: 'estg-2',
    paragraph: '§ 2 Abs. 1 EStG',
    title: 'Einkunftsarten',
    summary: 'Im Interview grenzt die Tätigkeit die möglichen Einkunftsarten ein. Bei mehreren Tätigkeiten prüfst du jede für sich. Ob eine selbstständige Tätigkeit freiberuflich oder gewerblich ist, hängt von der konkreten Arbeit ab.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__2.html',
  },
  'estg-41b': {
    sourceId: 'estg-41b',
    paragraph: '§ 41b Abs. 1 EStG',
    title: 'Lohnsteuerbescheinigung',
    summary: 'Auf der Lohnsteuerbescheinigung weist der Arbeitgeber unter anderem Arbeitslohn, einbehaltene Steuern und Sozialversicherungsbeiträge aus. Überprüfe die Werte anhand der angegebenen Zeilen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__41b.html',
  },
  'estg-19': {
    sourceId: 'estg-19',
    paragraph: '§ 19 Abs. 1 EStG',
    title: 'Arbeitslohn aus einer Beschäftigung',
    summary: 'Gehälter und Löhne aus einem Dienstverhältnis zählen zu den Einkünften aus nichtselbständiger Arbeit. Bei Arbeit im Ausland sind das Besteuerungsrecht und ein möglicher Grenzgängerstatus gesondert zu prüfen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__19.html',
  },
  'estg-22': {
    sourceId: 'estg-22',
    paragraph: '§ 22 EStG',
    title: 'Renten und andere Leistungen',
    summary: 'Gesetzliche Altersrenten zählen zu den sonstigen Einkünften. Wie viel davon steuerpflichtig ist, hängt unter anderem von der Rentenart und dem Rentenbeginn ab.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__22.html',
  },
  'estg-32': {
    sourceId: 'estg-32',
    paragraph: '§ 32 EStG',
    title: 'Kinder und Freibeträge',
    summary: 'Ob ein Kind berücksichtigt wird, hängt unter anderem von Alter, Verwandtschaft und bei volljährigen Kindern von weiteren Voraussetzungen ab. Für berücksichtigte Kinder kommen Freibeträge in Betracht.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__32.html',
  },
  'estg-10a': {
    sourceId: 'estg-10a',
    paragraph: '§ 10a EStG',
    title: 'Riester-Beiträge',
    summary: 'Für begünstigte Personen können zusätzliche Altersvorsorgebeiträge einschließlich Zulagen als Sonderausgaben berücksichtigt werden. Das Finanzamt prüft, ob der Abzug günstiger ist als die Zulage.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__10a.html',
  },
  'estg-32b': {
    sourceId: 'estg-32b',
    paragraph: '§ 32b EStG',
    title: 'Progressionsvorbehalt',
    summary: 'Bestimmte Lohnersatzleistungen wie Arbeitslosengeld und bestimmte nach einem Doppelbesteuerungsabkommen steuerfreie Einkünfte können den Steuersatz auf das übrige steuerpflichtige Einkommen beeinflussen. Prüfe dafür die Leistungsart oder das anwendbare Abkommen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__32b.html',
  },
  'estg-34': {
    sourceId: 'estg-34',
    paragraph: '§ 34 EStG',
    title: 'Außerordentliche Einkünfte',
    summary: 'Für bestimmte Entschädigungen kann eine ermäßigte Besteuerung in Betracht kommen. Prüfe dafür insbesondere den Zahlungszeitpunkt und ob die Einkünfte zusammengeballt zufließen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__34.html',
  },
  'estg-10': {
    sourceId: 'estg-10',
    paragraph: '§ 10 Abs. 1 EStG',
    title: 'Vorsorgeaufwendungen',
    summary: 'Je nach Versicherungsart können Beiträge zur Altersvorsorge oder zu weiteren Versicherungen als Sonderausgaben berücksichtigt werden. Die jeweiligen Voraussetzungen und Höchstbeträge sind gesondert zu prüfen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'estg-18-1-1': {
    sourceId: 'estg-18-1-1',
    paragraph: '§ 18 Abs. 1 Nr. 1 EStG',
    title: 'Freie Berufe',
    summary: 'Eine selbständig ausgeübte Übersetzungstätigkeit gehört zu den freien Berufen.',
    legalStatusDate: '16.12.2026',
    url: 'https://www.gesetze-im-internet.de/estg/__18.html',
  },
  'estg-4-5-6c': {
    sourceId: 'estg-4-5-6c',
    validFrom: ADVICE_PERIODS.officeDailyFrom,
    evidenceParagraph: '4',
    paragraph: '§ 4 Abs. 5 Nr. 6c EStG',
    title: 'Homeoffice-Tagespauschale',
    summary:
      'Für Tage mit überwiegender Tätigkeit zu Hause ohne Besuch der ersten Tätigkeitsstätte kommen 6 € je Tag in Betracht, höchstens 1.260 € im Jahr. Steht dauerhaft kein anderer Arbeitsplatz zur Verfügung, gelten Ausnahmen. Für denselben Zeitraum darfst du keine Arbeitszimmerkosten oder Jahrespauschale ansetzen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-9-1': {
    sourceId: 'estg-9-1',
    evidenceParagraph: '9a',
    paragraph: '§ 9 Abs. 1 EStG',
    title: 'Werbungskosten & Entfernungspauschale',
    summary:
      'Werbungskosten sind Aufwendungen zur Erwerbung, Sicherung und Erhaltung der Einnahmen. Bei Anstellung sind sie mit dem Arbeitnehmer-Pauschbetrag des jeweiligen Jahres zu vergleichen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-3c-1': {
    sourceId: 'estg-3c-1',
    paragraph: '§ 3c Abs. 1 EStG',
    title: 'Ausgaben im Zusammenhang mit steuerfreien Einnahmen',
    summary: 'Soweit Kosten unmittelbar wirtschaftlich mit steuerfreien Einnahmen zusammenhängen, sind sie grundsätzlich nicht abziehbar. Ob die Erstattung steuerfrei war, ist gesondert zu klären.',
    legalStatusDate: N_GRE_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__3c.html',
  },
  'estg-9-1-4a': {
    sourceId: 'estg-9-1-4a',
    paragraph: '§ 9 Abs. 1 Nr. 4a EStG',
    title: 'Reise- und Fahrtkosten bei Auswärtstätigkeit',
    summary:
      'Fahrten zu einer Fortbildungsstätte oder auf Dienstreise sind keine Fahrten zur ersten Tätigkeitsstätte: Du kannst jeden gefahrenen Kilometer (Hin- und Rückfahrt) mit dem Satz des Bundesreisekostengesetzes (Pkw 0,30 €) oder die tatsächlichen Ticketkosten ansetzen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-1-6': {
    sourceId: 'estg-9-1-6',
    paragraph: '§ 9 Abs. 1 Nr. 6 EStG',
    title: 'Arbeitsmittel & Computerhardware',
    summary:
      'Beruflich genutzte Arbeitsmittel bis 800 € netto (952 € brutto) sowie Computerhardware und Software (BMF-Schreiben vom 22.02.2022) können im Jahr der Anschaffung in Höhe des beruflichen Nutzungsanteils sofort abgezogen werden.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-4a': {
    sourceId: 'estg-9-4a',
    paragraph: '§ 9 Abs. 4a EStG',
    title: 'Verpflegungsmehraufwendungen',
    summary:
      'Bei beruflicher Auswärtstätigkeit oder Fortbildung außerhalb deiner Wohnung und ersten Tätigkeitsstätte gelten Pauschalen: 14 € ab mehr als 8 Stunden Abwesenheit (sowie für An- und Abreisetage bei Übernachtung) und 28 € für volle 24-Stunden-Tage.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-6': {
    sourceId: 'estg-9-6',
    paragraph: '§ 9 Abs. 6 EStG',
    title: 'Erst- und Zweitausbildung',
    summary:
      'Aufwendungen für eine Berufsausbildung oder ein Studium nach einer bereits abgeschlossenen ersten Ausbildung (Zweitausbildung, z. B. Master nach Bachelor) sind unbeschränkt als Werbungskosten abziehbar.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-10b': {
    sourceId: 'estg-10b',
    paragraph: '§ 10b EStG',
    title: 'Steuerbegünstigte Zuwendungen (Spenden)',
    summary:
      'Spenden und Mitgliedsbeiträge zur Förderung steuerbegünstigter Zwecke sind bis zu 20 % des Gesamtbetrags der Einkünfte direkt als Sonderausgaben abziehbar (bis 300 € je Einzelspende genügt der Kontoauszug als vereinfachter Nachweis).',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10b.html',
  },
  'estg-10-1-5': {
    sourceId: 'estg-10-1-5',
    paragraph: '§ 10 Abs. 1 Nr. 5 EStG',
    title: 'Kinderbetreuungskosten',
    summary:
      'Kinderbetreuungskosten für Kinder bis zum 14. Lebensjahr (Kita, Tagesmutter, Hort) sind zu 80 %, höchstens 4.800 € je Kind, als Sonderausgaben abziehbar (bis 2024: zwei Drittel, höchstens 4.000 €), sofern eine Rechnung vorliegt und unbar gezahlt wurde.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'estg-35a': {
    sourceId: 'estg-35a',
    paragraph: '§ 35a Abs. 3 EStG',
    title: 'Handwerkerleistungen im Haushalt',
    summary:
      'Für Handwerkerleistungen im eigenen Haushalt ermäßigt sich die Einkommensteuer um 20 % der Arbeitskosten einschließlich Maschinen- und Fahrtkosten und Umsatzsteuer, höchstens 1.200 € im Jahr; Material zählt nicht, öffentlich geförderte Maßnahmen sind ausgeschlossen, und es braucht eine Rechnung und eine Überweisung.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__35a.html',
  },
  'estg-33': {
    sourceId: 'estg-33',
    paragraph: '§ 33 EStG',
    title: 'Krankheitskosten als außergewöhnliche Belastung',
    summary:
      'Krankheitskosten wie Arzt, Zahnarzt, Brille oder Medikamente auf Rezept sind außergewöhnliche Belastungen, soweit ihr sie selbst getragen habt; abziehbar ist der Teil über der zumutbaren Belastung. Eine Schönheitsoperation ohne medizinische Notwendigkeit zählt nicht.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__33.html',
  },
  'estg-10-1-3': {
    sourceId: 'estg-10-1-3',
    paragraph: '§ 10 Abs. 1 Nr. 3 EStG',
    title: 'Beiträge zur Basis-Krankenversicherung',
    summary:
      'Beiträge zu einer Krankenversicherung, soweit sie eine Basisabsicherung bieten, sind als Sonderausgaben voll abziehbar; dazu gehört die Grundversicherung einer Schweizer Krankenkasse. Prämien für ein Kind zählen bei den Eltern, die sie tragen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'ao-355': {
    sourceId: 'ao-355',
    paragraph: '§ 355 Abs. 1 AO',
    title: 'Einspruchsfrist gegen Steuerbescheide',
    summary:
      'Ein Einspruch gegen den Einkommensteuerbescheid ist innerhalb eines Monats nach Bekanntgabe des Bescheids beim Finanzamt einzulegen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/ao_1977/__355.html',
  },
  'estg-4-3': {
    sourceId: 'estg-4-3',
    paragraph: '§ 4 Abs. 3 EStG',
    title: 'Gewinn als Überschuss der Betriebseinnahmen über die Betriebsausgaben',
    summary:
      'Wer weder zur Buchführung mit regelmäßigen Abschlüssen verpflichtet ist noch freiwillig entsprechende Bücher und Abschlüsse führt, kann den Gewinn als Überschuss der Betriebseinnahmen über die Betriebsausgaben ermitteln.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-22a': {
    sourceId: 'estg-22a',
    paragraph: '§ 22a EStG',
    title: 'Rentenbezugsmitteilung',
    summary:
      'Rentenversicherungsträger, Pensionskassen und Versicherer übermitteln der Finanzverwaltung jedes Jahr, welche Rente sie gezahlt haben und seit wann (Rentenbezugsmitteilung). Die Mitteilung an dich nennt dieselben Werte; sie gehören in die Anlage R.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__22a.html',
  },
  'estg-45a': {
    sourceId: 'estg-45a',
    paragraph: '§ 45a Abs. 2 EStG',
    title: 'Steuerbescheinigung über Kapitalerträge',
    summary:
      'Die Bank stellt dir eine Bescheinigung nach amtlichem Muster aus: die Kapitalerträge des Jahres, den genutzten Sparer-Pauschbetrag und die einbehaltene Kapitalertragsteuer mit Solidaritätszuschlag und Kirchensteuer. Ihre Werte gehören in die Anlage KAP.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__45a.html',
  },
  'estg-37': {
    sourceId: 'estg-37',
    paragraph: '§ 37 Abs. 1 und 3 EStG',
    title: 'Einkommensteuer-Vorauszahlungen',
    summary:
      'Das Finanzamt setzt Vorauszahlungen auf die Einkommensteuer des laufenden Jahres fest, fällig am 10. März, 10. Juni, 10. September und 10. Dezember. Es kann sie anpassen, wenn die Steuer voraussichtlich anders ausfällt.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__37.html',
  },
}

/** Both the draft and the opened citation describe the tax year of the case. */
export function childcareLimitText(year: number): string {
  const rule = valueForYear(CHILDCARE_DEDUCTION_STEPS, year)
  const share = rule.denominator === 3 ? 'zwei Drittel' : (100 * rule.numerator / rule.denominator) + ' %'
  return share + ', höchstens ' + formatEur(rule.capEur) + ' je Kind'
}

export function legalSourceForYear(source: AdvisorLegalSource, year: number | undefined): AdvisorLegalSource {
  if (source.sourceId === 'estg-4-5-6b' && year === ADVICE_PERIODS.officeDailyArchiveYear) {
    return {
      ...source, validFrom: year, validTo: year, title: 'Arbeitszimmer und Homeoffice 2022',
      summary: '2022 waren für einen Tag ausschließlich zu Hause ohne Besuch einer auswärtigen Tätigkeitsstätte 5 € möglich, höchstens 600 € im Jahr. Das galt ohne häusliches Arbeitszimmer oder beim Verzicht auf den Abzug seiner Kosten.',
      url: 'https://esth.bundesfinanzministerium.de/lsth/2022/A-Einkommensteuergesetz/II-Einkommen/3-Gewinn/Paragraf-4/inhalt.html',
    }
  }
  if (source.sourceId !== 'estg-10-1-5' || year === undefined) return source
  return {
    ...source,
    summary: 'Für die Betreuung von Kindern unter 14 Jahren sind ' + year + ' ' + childcareLimitText(year) + ' als Sonderausgaben abziehbar. Dafür brauchst du eine Rechnung und einen Nachweis der unbaren Zahlung.',
    ...(year < RULE_CHANGE_YEARS.childcareEightyPercent ? { url: 'https://amtliche-handbuecher.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/II-Einkommen-2-24b/5-Sonderausgaben-10-10g/Paragraf-10/inhalt.html' } : {}),
  }
}

export function sourceApplies(source: AdvisorLegalSource, year: number): boolean {
  return (source.validFrom === undefined || year >= source.validFrom) &&
    (source.validTo === undefined || year <= source.validTo)
}

/** Verified against the headnotes of the BFH decisions. Recheck applicability before extending scope. */
// checkedOn dates an AI-assisted source comparison, not human legal approval.
export const HOUSEHOLD_DECISIONS = [
  {
    court: 'BFH', date: '20.11.2025', docket: 'VI R 4/23', checkedOn: '2026-12-13', url: ADVICE_SOURCES.parking,
    holding: 'Bei doppelter Haushaltsführung zählen notwendige Kosten eines gemieteten Pkw-Stellplatzes zu den Werbungskosten außerhalb der Obergrenze für Unterkunftskosten.',
    clarify: 'Notwendigkeit und Höhe der Stellplatzmiete separat prüfen.',
  },
  {
    court: 'BFH', date: '19.05.2026', docket: 'VIII R 15/24', checkedOn: '2026-12-13', url: ADVICE_SOURCES.familyTrips,
    holding: 'Bei Selbständigen sind ein eigener Hausstand außerhalb des Tätigkeitsschwerpunkts und Wohnen am Tätigkeitsschwerpunkt zu prüfen. Familienheimfahrten verbinden diese beiden Orte.',
    clarify: 'Betriebsstätten, Wohnorte und Fahrten klären. Keine pauschale Übernahme tatsächlicher Kosten.',
  },
] as const
