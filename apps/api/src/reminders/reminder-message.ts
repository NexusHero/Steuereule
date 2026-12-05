import type { DeadlineReminderKind, DueReminder } from '@steuereule/core'
import type { PrefillNotice, ReminderDispatch, ReminderNotice, WageTaxCertificateNotice } from './reminder-channel.js'

/** A rendered reminder e-mail: subject, text and HTML body, and the one-click URL for List-Unsubscribe. */
export interface ReminderEmailContent {
  readonly subject: string
  readonly text: string
  readonly html: string
  readonly listUnsubscribe: string
}

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

function when(remainingDays: number): string {
  if (remainingDays === 0) return 'heute'
  if (remainingDays === 1) return 'morgen'
  return `in ${remainingDays} Tagen`
}

/** The wording of each kind. Only the year, the day and the days left are filled in (ADR-0118 §5). */
const COPY: Readonly<Record<DeadlineReminderKind, (reminder: DueReminder) => { subject: string; lead: string; action: string }>> = {
  'objection-deadline': (reminder) => ({
    subject: `Einspruchsfrist für deinen Steuerbescheid ${reminder.taxYear} endet ${when(reminder.remainingDays)}`,
    lead:
      `Die Einspruchsfrist für deinen Steuerbescheid ${reminder.taxYear} endet am ${germanDay(reminder.endsOn)} (${when(reminder.remainingDays)}). ` +
      'Prüfe den Bescheid in SteuerEule, solange ein Einspruch noch möglich ist.',
    action: 'Zur Bescheidprüfung',
  }),
  'filing-deadline': (reminder) => ({
    subject: `Abgabefrist für deine Steuererklärung ${reminder.taxYear} endet ${when(reminder.remainingDays)}`,
    lead:
      `Falls du zur Abgabe verpflichtet bist: Die Abgabefrist für deine Steuererklärung ${reminder.taxYear} endet am ${germanDay(reminder.endsOn)} ` +
      `(${when(reminder.remainingDays)}). Deine Erklärung in SteuerEule ist noch nicht abgegeben.`,
    action: 'Zur Abgabe',
  }),
  // The date only, never the amount (ADR-0118 amendment 2026-12-04).
  'prepayment-due': (reminder) => ({
    subject: `Vorauszahlung zur Einkommensteuer ${reminder.taxYear} ist ${when(reminder.remainingDays)} fällig`,
    lead:
      `Am ${germanDay(reminder.endsOn)} (${when(reminder.remainingDays)}) ist eine Vorauszahlung zur Einkommensteuer ${reminder.taxYear} fällig. ` +
      'Den Betrag deines Vorauszahlungsbescheids findest du in SteuerEule.',
    action: 'Zu den Vorauszahlungen',
  }),
  'wage-tax-allowance-expiry': (reminder) => ({
    subject: 'Dein Lohnsteuer-Freibetrag läuft bald aus',
    lead:
      `Der Freibetrag, den du eingetragen hast, gilt bis zum ${germanDay(reminder.endsOn)} (${when(reminder.remainingDays)}). ` +
      'Willst du ihn weiter nutzen, beantrage ihn rechtzeitig neu.',
    action: 'Zum Freibetrag',
  }),
}

function certificateCopy(notice: WageTaxCertificateNotice): { subject: string; lead: string; action: string } {
  return {
    subject: `Lohnsteuerbescheinigung ${notice.taxYear}: Dein Arbeitgeber hat sie gemeldet`,
    lead:
      `Dein Arbeitgeber hat die Lohnsteuerbescheinigung für ${notice.taxYear} inzwischen gemeldet. ` +
      'Du findest sie in Mein ELSTER oder auf dem Ausdruck deines Arbeitgebers; trage die Werte in SteuerEule ein.',
    action: 'Zur Lohnsteuerbescheinigung',
  }
}

/** A list of years as one reads it: „2025“, „2024 und 2025“, „2023, 2024 und 2025“. */
function yearList(years: readonly number[]): string {
  const sorted = [...years].sort((a, b) => a - b).map(String)
  return sorted.length <= 1 ? (sorted[0] ?? '') : `${sorted.slice(0, -1).join(', ')} und ${sorted.at(-1)}`
}

/**
 * ADR-0121 rule 11: the notice of new reports names the years and nothing of the reports: no amount, no sender, no
 * kind. What arrived the person sees in the app.
 */
function noticeCopy(notice: PrefillNotice): { subject: string; lead: string; action: string } {
  const years = yearList(notice.taxYears)
  return {
    subject: `Neue Meldungen vom Finanzamt für ${years}`,
    lead:
      `Beim wöchentlichen Abruf sind neue oder korrigierte Meldungen vom Finanzamt für ${years} angekommen. ` +
      'SteuerEule hat sie als Vorschläge eingetragen; nichts ist bestätigt, bis du es unter „Prüfen & bestätigen“ ansiehst.',
    action: 'Zu „Prüfen & bestätigen“',
  }
}

function copyOf(notice: ReminderNotice): { subject: string; lead: string; action: string } {
  if (notice.kind === 'new-tax-office-reports') return noticeCopy(notice)
  if (notice.kind === 'wage-tax-certificate') return certificateCopy(notice)
  return COPY[notice.kind](notice)
}

const WHY = 'Du bekommst diese E-Mail, weil du diese Erinnerung in SteuerEule eingeschaltet hast.'
const UNSUBSCRIBE = 'Diese Erinnerung abbestellen'
const SETTINGS = 'Alle Erinnerungen stellst du im Profil ein.'

/**
 * The reminder e-mail (ADR-0118 §5). It is built from the dispatch alone, which has no field for an amount, a tax ID,
 * a name or anything else of the account; no salutation with a name.
 */
export function renderReminderEmail(dispatch: ReminderDispatch): ReminderEmailContent {
  const { subject, lead, action } = copyOf(dispatch.reminder)
  const unsubscribeUrl = dispatch.unsubscribe.pageUrl
  return {
    subject,
    text: `Hallo,\n\n${lead}\n\n${action}: ${dispatch.appUrl}\n\nDeine SteuerEule\n\n${WHY}\n${UNSUBSCRIBE}: ${unsubscribeUrl}\n${SETTINGS}`,
    html:
      '<p>Hallo,</p>' +
      `<p>${escapeHtml(lead)}</p>` +
      `<p><a href="${escapeHtml(dispatch.appUrl)}">${escapeHtml(action)}</a></p>` +
      '<p>Deine SteuerEule</p>' +
      `<p style="font-size:12px;color:#666">${escapeHtml(WHY)} <a href="${escapeHtml(unsubscribeUrl)}">${escapeHtml(UNSUBSCRIBE)}</a>. ${escapeHtml(SETTINGS)}</p>`,
    listUnsubscribe: dispatch.unsubscribe.oneClickUrl,
  }
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
