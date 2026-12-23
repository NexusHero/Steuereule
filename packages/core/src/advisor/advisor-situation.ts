import { majorText, roundHalfUp, WHOLE_EURO, type Cents } from '../common/cents'
import type { CaseDigest } from './advisor-types'

/**
 * The situation of the household (#501): what the owl knows before the first question of every
 * conversation. Two parts: a profile the app builds from what is entered, and a text the user
 * writes about what no form asks. Neither carries a name, an address or an identifier.
 */
export const ADVISOR_SITUATION_MAX_CHARS = 1500

export type SituationTextCheck = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: string }

/** The user's own text as it may be stored: lines kept, blank runs collapsed, within the length. Empty clears it. */
export function tidySituationText(raw: string): SituationTextCheck {
  const text = raw
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (text.length > ADVISOR_SITUATION_MAX_CHARS) return { ok: false, reason: `Die Beschreibung darf höchstens ${ADVISOR_SITUATION_MAX_CHARS} Zeichen haben.` }
  return { ok: true, text }
}

/** Moved to the shared date module (ADR-0097); re-exported so existing imports stay valid. */
export { ageAtEndOfYear } from '../common/dates'

const approximateEuro = (amount: Cents | null) => amount === null ? 'keine Angabe' : `rund ${majorText(roundHalfUp(amount, 100 * WHOLE_EURO))} €`
const euro = (value: number | null): string => (value === null ? 'keine Angabe' : `rund ${Math.round(value / 100) * 100} €`)

/** What the model reads first about the case, in words instead of field names. */
export function describeSituationForPrompt(digest: CaseDigest, ownText: string | undefined): string {
  const ages = digest.childrenAges ?? []
  const work = digest.commuteAndWorkdays
  const lines = [
    'Situation des Haushalts (dein Startwissen für jedes Gespräch, ohne Namen):',
    `- Steuerjahr ${digest.taxYear}, Veranlagung: ${digest.filingStatus === 'zusammen' ? 'zusammen (Ehe oder Lebenspartnerschaft)' : 'einzeln'}`,
    `- Beruf: ${digest.profession ?? 'keine Angabe'}`,
    `- Kinder: ${digest.childrenCount === 0 ? 'keine erfasst' : `${digest.childrenCount}${ages.length > 0 ? ` (Alter am Jahresende: ${ages.join(', ')})` : ''}`}`,
    `- Lohn: brutto ${euro(digest.lstbPersonA.grossWageEur)}; Arbeitsweg ${work.distanceKm === null ? 'keine Angabe' : `${work.distanceKm} km`}; Homeoffice-Tage ${work.homeOfficeDays ?? 'keine Angabe'}`,
    `- Grenzgänger Schweiz: ${digest.crossBorder.isCrossBorderCh ? 'ja' : 'nein'}`,
    `- Vermietung: ${digest.rentalObjectsCount === 0 ? 'keine' : `${digest.rentalObjectsCount} Objekt(e)`}; Kapitalerträge: ${euro(digest.capitalGainEur)}`,
    ...describeFurtherFacts(digest),
  ]
  const own = (ownText ?? '').trim()
  lines.push(
    own === ''
      ? 'In eigenen Worten hat der Nutzer seine Situation noch nicht beschrieben. Erfährst du etwas Dauerhaftes, das kein Formular fragt (Hauskauf, Elternzeit, Jobwechsel, geplante Selbstständigkeit, Pflege von Angehörigen), schlage es mit `suggest_situation` vor.'
      : `In eigenen Worten des Nutzers (gilt in jedem Gespräch und über alle Jahre):\n${own}`,
  )
  return lines.join('\n')
}

/** The further facts as short lines; only what is entered, so an empty case stays short. */
function describeFurtherFacts(digest: CaseDigest): string[] {
  const further = digest.furtherFacts
  if (!further) return []
  const lines: string[] = []
  if (further.singleParent) lines.push('- Alleinerziehend: ja')
  if (further.pension) lines.push(`- Rente: ${further.pension.kind ?? 'Art offen'}, ${euro(further.pension.annualEur)} im Jahr`)
  const rentals = further.rentals
  if (digest.rentalObjectsCount > 0) lines.push(`- Vermietung zusammen: Miete ${euro(rentals.rentEur)}, Werbungskosten ${euro(rentals.expensesEur)}, Schuldzinsen ${euro(rentals.loanInterestEur)}`)
  const capital = further.capital
  if (digest.capitalGainEur !== null || capital.depot !== null) {
    lines.push(`- Kapital: Depot ${capital.depot ?? 'offen'}, einbehaltene Kapitalertragsteuer ${approximateEuro(capital.withheldTaxCent)}, genutzter Sparer-Pauschbetrag ${approximateEuro(capital.saverAllowanceUsedCent)}`)
  }
  const other: [string, number | null][] = [
    ['Nebenjob brutto', further.sideJobGrossEur],
    ['Lohnersatzleistungen (Progressionsvorbehalt)', further.wageReplacementEur],
    ['Abfindung', further.severanceEur],
    ['Krankheitskosten', further.healthCostsEur],
    ['Haushaltsnahe Dienste und Handwerker', further.householdServicesEur],
  ]
  for (const [label, value] of other) if (value !== null) lines.push(`- ${label}: ${euro(value)}`)
  if (further.leave) {
    lines.push(`- Arbeitstage laut Maske: ${digest.commuteAndWorkdays.workdays ?? 'offen'} nach ${further.leave.vacationDays} Urlaubs- und ${further.leave.sickDays} Krankheitstagen (beides eingetragen)`)
  }
  if (further.returnStatus === 'assessed') lines.push('- Bescheid vorhanden. Bei Fristfragen den Bescheid und die Einspruchsfrist prüfen.')
  if (further.returnStatus === 'filed') lines.push('- Erklärung bereits eingereicht. Keine erneute Abgabe anmahnen.')
  if (further.filingDeadline) {
    lines.push(`- Abgabefrist mit Pflicht: ${further.filingDeadline}; freiwillig (Antragsveranlagung) bis ${further.voluntaryFilingDeadline ?? 'offen'}`)
  }
  lines.push(`- Beantwortete Interviewfragen: ${further.answeredQuestions}${further.filingStatusAnswered ? '' : '; Veranlagung noch nicht gefragt'}`)
  return lines
}
