import { centsFromEuro } from '../common/cents'
import { ADVICE_PERIODS, getTaxYearParameters, SWISS_RETURN_RULE } from '../math/tax-parameters'
import { CROSS_BORDER_NON_RETURN_DAYS } from '../domains/cross-border'
import { homeOfficeAllowance } from '../engine/tax-estimate'

// Independent acceptance values. Do not generate these from the calculator they check.
const archive = 'https://esth.bundesfinanzministerium.de/'
const income = '/A-Einkommensteuergesetz/II-Einkommen'
const ch = 'https://www.bundesfinanzministerium.de/Content/DE/Standardartikel/Themen/Steuern/Internationales_Steuerrecht/Staatenbezogene_Informationen/Laender_A_Z/Schweiz/'
const bfh = 'https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/'
export const ADVICE_SOURCES = {
  office2022: archive + 'lsth/2022' + income + '/3-Gewinn/Paragraf-4/inhalt.html',
  office2023: archive + 'esth/2023' + income + '/3-Gewinn/Paragraf-4/inhalt.html',
  office2024: archive + 'esth/2024' + income + '-2-24b/3-Gewinn-4-7i/Paragraf-4/inhalt.html',
  office2025: archive + 'esth/2025' + income + '-2-24b/3-Gewinn-4-7i/Paragraf-4/inhalt.html',
  office2026: 'https://www.gesetze-im-internet.de/estg/__4.html',
  employee2022: archive + 'esth/2022' + income + '/4-Ueberschuss-der-Einnahmen-ueber-die-Werbungskosten/Paragraf-9a/inhalt.html',
  employee2023: archive + 'esth/2023' + income + '/4-Ueberschuss-der-Einnahmen-ueber-die-Werbungskosten/Paragraf-9a/inhalt.html',
  employee2024: 'https://esth.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/II-Einkommen-2-24b/4-Ueberschuss-der-Einnahmen-ueber-die-Wk-8-9a/Paragraf-9a/inhalt.html',
  employee2025: 'https://esth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/4-Ueberschuss-der-Einnahmen-ueber-die-Wk-8-9a/Paragraf-9a/paragraf-9a.html',
  employee2026: 'https://www.gesetze-im-internet.de/estg/__9a.html',
  commute2025: archive + 'lsth/2025/tabellarische-Uebersicht/9.html',
  commute2026: 'https://www.gesetze-im-internet.de/estg/__9.html',
  officeGuidance: 'https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-19/I/inhalt.html',
  parking: bfh + 'STRE202520380/',
  familyTrips: bfh + 'STRE202610178/',
  treaty: ch + '1972-09-09-Schweiz-DBA.html',
  treaty2026: ch + '2026-07-15-Schweiz-DBA-Bekanntmachung-Neufassung.pdf?__blob=publicationFile#page=16',
} as const

export const REVIEWED_YEARS = [2022, 2023, 2024, 2025, 2026] as const
export type AdviceYear = typeof REVIEWED_YEARS[number]
export function reviewedYear(year: number): year is AdviceYear {
  return REVIEWED_YEARS.some((candidate) => year === candidate)
}

export function officeEvidence(year: AdviceYear) {
  const old = year < ADVICE_PERIODS.officeDailyFrom
  return {
    year, norm: old ? '§ 4 Abs. 5 Satz 1 Nr. 6b Satz 4 EStG' : '§ 4 Abs. 5 Satz 1 Nr. 6c EStG',
    daily: old ? 5 : 6, maximum: old ? 600 : 1260, employee: old ? 1200 : 1230,
    law: ADVICE_SOURCES[`office${year}`],
    employeeLaw: ADVICE_SOURCES[`employee${year}`],
    test: old
      ? 'Ausschließlich zu Hause gearbeitet und keine auswärtige Betätigungsstätte besucht? Kein Arbeitszimmerabzug für dieselbe Zeit.'
      : 'Überwiegend zu Hause gearbeitet und keine erste Tätigkeitsstätte aufgesucht? Falls dauerhaft kein anderer Arbeitsplatz verfügbar war, die Ausnahme gesondert prüfen.',
    guidance: old ? null : 'BMF vom 15.08.2023, BStBl I S. 1551 · ' + ADVICE_SOURCES.officeGuidance,
  }
}

export function adviceConflicts(year: AdviceYear, params = getTaxYearParameters(year)) {
  const ref = officeEvidence(year)
  const { homeOffice, lumpSums, commute } = params
  const issues: string[] = []
  if (homeOffice.dailyRateEur !== ref.daily || homeOffice.maxAnnualEur !== ref.maximum ||
      homeOffice.maxDays * ref.daily !== ref.maximum || homeOfficeAllowance(year, 365) !== ref.maximum) issues.push('Homeoffice')
  if (lumpSums.employee !== ref.employee) issues.push('Arbeitnehmer-Pauschbetrag')
  if (commute.firstKmThreshold !== (year >= ADVICE_PERIODS.uniformCommuteFrom ? 0 : 20) || centsFromEuro(commute.rateFirstEur) !== (year >= ADVICE_PERIODS.uniformCommuteFrom ? 38 : 30) ||
      centsFromEuro(commute.rateAdditionalEur) !== 38 || commute.maxWithoutCarEur !== 4500) issues.push('Entfernungspauschale')
  if (CROSS_BORDER_NON_RETURN_DAYS !== 60 || SWISS_RETURN_RULE.from !== ADVICE_PERIODS.swissShareFrom || Math.abs(SWISS_RETURN_RULE.minimumShare - 0.2) > Number.EPSILON) issues.push('DBA Schweiz')
  return issues
}

export function adviceEvidenceForNorm(year: number, paragraph: string) {
  if (!reviewedYear(year)) return null
  const ref = officeEvidence(year)
  if (paragraph === '4') return { topic: 'Homeoffice', ...ref }
  if (paragraph === '9a') return { year, topic: 'Arbeitnehmer-Pauschbetrag', amount: ref.employee, source: ref.employeeLaw }
  if (paragraph === '9' && year >= ADVICE_PERIODS.commuteSourcesFrom) return {
    year, topic: 'Entfernungspauschale', first20: year >= ADVICE_PERIODS.uniformCommuteFrom ? 0.38 : 0.30, further: 0.38,
    source: year >= ADVICE_PERIODS.uniformCommuteFrom ? ADVICE_SOURCES.commute2026 : ADVICE_SOURCES.commute2025,
  }
  return null
}
