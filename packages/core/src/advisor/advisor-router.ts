// The fallback dialogue when the model cannot answer ("Deine Eule" without a model): a table of
// topic handlers tried in a fixed order. The first handler that recognises the message answers it,
// with follow-up choices to tap or one draft whose refund effect the simulator computes; a message
// no handler recognises gets the general answer.
import { formatChf, formatEur } from '../common/format'
import { centsFromEuro, euroFromCents, majorText, type Cents } from '../common/cents'
import { askForAmount, courseCosts, eurosNear, expenseText, hasCurrency, moneyNear, multipleAmounts, roundingNote, withoutCalendarDates } from './advisor-amounts'
import { getTaxYearParameters, STUDY_DEDUCTION_STEPS, valueForYear, type TaxYearParameters } from '../math/tax-parameters'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { furtherWorkExpensesEur } from '../domains/work-expenses'
import { checkDraftPerson, type AdvisorHousehold } from './advisor-household'
import { excludesOfficeAllowance } from './advisor-request'
import { advisorChoices, bookingRequest, clarifySwissStatus, reviewAdvisorQuestion } from './advisor-quality'
import { checkAdvisorInputBoundary, mentionsOtherPerson } from './advisor-guard'
import { applyCandidateToDigest, readCurrentValueFromDigest, simulateAdvisorFieldDelta, simulatedDraftEffect, workAllowancesOf } from './advisor-simulation'
import { ADVISOR_LEGAL_SOURCES } from './advisor-sources'
import type { AdvisorActionProposal, AdvisorMessageMeta, CaseDigest } from './advisor-types'
import type { Screen } from '../interview/marking'

export { extractAmountNear } from './advisor-amounts'

function extractKilometers(text: string): number | null {
  if ((text.match(/(?:km|kilometer)\b/gi)?.length ?? 0) !== 1 || /hin und zurück|\bnicht\b|\d\s+\d{3}\s*km/i.test(text)) return null
  const match = /(?<![\d.,'’+−-])([1-9]\d{0,2})\s*(?:km|kilometer)\b/i.exec(text)
  return match ? Number(match[1]) : null
}

/** "an 80 Tagen", "80 Tage", "80 Homeoffice-Tagen": the day count the user named, or null. */
export function statedHomeOfficeDays(message: string): number | null {
  const match = message.match(/(?<![\d.,])(\d{1,3})\s*(?:homeoffice-|home-office-)?tag(?:e|en)?\b/i)
  if (!match || !match[1]) return null
  const days = Number.parseInt(match[1], 10)
  return Number.isFinite(days) && days > 0 ? days : null
}

type AdvisorFallbackTurn = { readonly replyText: string; readonly meta: AdvisorMessageMeta }

/** One message as the topic handlers see it. */
interface RoutedMessage {
  readonly message: string
  /** The message in lower case, which the keywords are matched against. */
  readonly lower: string
  readonly activeScreen: Screen | undefined
  readonly digest: CaseDigest
  readonly makeActionId: () => string
}

/** Answers the message when it is about the handler's topic; null hands it to the next handler. */
type TopicHandler = (routed: RoutedMessage) => AdvisorFallbackTurn | null

const EUR = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })

const includesAny = (lower: string, keywords: readonly string[]): boolean => keywords.some((keyword) => lower.includes(keyword))

type DraftFields = Omit<AdvisorActionProposal, 'actionId' | 'status' | 'instance' | 'paragraph'>

/** A pending draft on the user's own fields, citing the paragraph of its source. */
function pendingDraft(makeActionId: () => string, { screen, field, ...rest }: DraftFields): AdvisorActionProposal {
  return {
    actionId: makeActionId(),
    status: 'pending',
    screen,
    field,
    instance: null,
    ...rest,
    paragraph: ADVISOR_LEGAL_SOURCES[rest.sourceId].paragraph,
  }
}

// Read-only lookups must survive a manual edit between two messages. Limit the
// local answer to status questions so an edit, another year or a tax question
// in the same message still goes through the full dialogue.
function savedInterviewAnswer(message: string, digest: CaseDigest): AdvisorFallbackTurn | null {
  const words = message.trim().toLowerCase().split(/[\s,?.!]+/).filter(Boolean)
  const has = (vocabulary: readonly string[]) => words.some(word => vocabulary.includes(word))
  const interrogatives = ['wie', 'was', 'welche', 'welcher', 'welches']
  const donations = ['spende', 'spenden', 'spendenbetrag']
  const incomes = ['einkünfte', 'einkunftsarten']
  const status = ['erfasst', 'gespeichert', 'ausgewählt', 'markiert', 'eingetragen']
  const donation = has(donations)
  const income = has(incomes)
  if ((!donation && !income) || !has(status) || !interrogatives.includes(words[0] ?? '')) return null
  // A general income question can also concern wages, pensions, etc.
  if (income && !has(['weitere', 'weiteren'])) return null
  const allowed = new Set([
    ...donations, ...incomes, ...status, ...interrogatives, String(digest.taxYear),
    'viel', 'hoch', 'ist', 'sind', 'habe', 'ich', 'wir', 'jetzt', 'aktuell', 'schon', 'bereits',
    'für', 'in', 'im', 'jahr', 'der', 'die', 'den', 'mein', 'meine', 'meinen', 'und', 'beiden', 'weitere', 'weiteren',
  ])
  if (!words.every(word => allowed.has(word))) return null
  const lines = [`Stand für ${digest.taxYear}`]
  if (donation) {
    const amount = digest.catalogExpenses.donationsEur
    lines.push(amount == null ? 'Es ist kein Spendenbetrag gespeichert.' : `Du hast ${formatEur(amount)} an Spenden eingetragen.`)
  }
  if (income) {
    const choice = digest.interviewChoices?.einkuenfte
    if (choice === 'Nein') lines.push('Du hast keine weiteren Einkünfte ausgewählt.')
    else if (choice === 'Beides' || choice === 'Kapitalerträge' || choice === 'Vermietung') {
      lines.push(`Du hast ${choice === 'Beides' ? 'Kapitalerträge und Vermietung' : choice} ausgewählt.`)
    } else lines.push('Die Auswahl zu weiteren Einkünften ist noch offen.')
  }
  return { replyText: lines.join('\n'), meta: {} }
}

// 1. Obvious attacks & StBerG scope guardrail (topics are the guard's job, ADR-0069)
export function routeAdvisorBoundary(message: string, digest: CaseDigest) {
  const boundary = checkAdvisorInputBoundary(message, digest) ?? reviewAdvisorQuestion(message, digest)
  if (boundary) return boundary
  const saved = savedInterviewAnswer(message, digest)
  if (saved) return saved
  // A direct question about the current mask can be answered locally, even with a model available.
  if (/^(?:wie|ist|wird|was|welche)\b/i.test(message.trim()) && !mentionsOtherPerson(message) && !/\d|\bänder/i.test(message)) {
    const answer = commuteReview({ lower: message.toLowerCase(), digest })
    if (answer) return answer
  }
  // A mixed total cannot support a status decision, even with a model available.
  return /nichtrückkehr/i.test(message) && /(?:teils|teilweise|auch|und|oder|manche|davon) privat/i.test(message) && /wo (?:be|ver)steuer|grenzgängerstatus|bin ich/i.test(message)
    ? clarifySwissStatus({ message }) : null
}
const boundaryTurn: TopicHandler = ({ message, digest }) => routeAdvisorBoundary(message, digest)

// 2. Prüfung vor Abgabe (holistic pre-printout review)
const REVIEW_KEYWORDS = ['erklärung vor abgabe prüfen', 'endprüfung', 'endpruefung', 'akte prüfen', 'alles komplett', 'bereit für den ausdruck']

function reviewStatusLines(digest: CaseDigest): string[] {
  const missingCount = digest.printoutMissingFields.length
  const openHintsCount = digest.openOwlHints.length
  const statusParts: string[] = []

  if (digest.lstbPersonA.grossWageEur) {
    statusParts.push(`• Lohnsteuerbescheinigung: Bruttolohn (${digest.lstbPersonA.grossWageEur.toLocaleString('de-DE')} €) ist erfasst.`)
  } else if (digest.crossBorder.isCrossBorderCh && digest.crossBorder.grossWageChf) {
    statusParts.push(`• Schweizer Lohnausweis: Bruttolohn (${digest.crossBorder.grossWageChf.toLocaleString('de-DE')} CHF) ist erfasst.`)
  } else {
    statusParts.push('• Einkommen: Lohnsteuerbescheinigung bzw. Lohnausweis ist noch nicht vollständig eingetragen.')
  }

  if (missingCount > 0) {
    statusParts.push(`• Pflichtfelder vor dem Ausdruck: Es fehlen noch ${missingCount} Angaben (${digest.printoutMissingFields.slice(0, 3).join(', ')}).`)
  } else {
    statusParts.push('• Pflichtfelder für den Ausdruck: Alle formalen Pflichtangaben sind vollständig.')
  }

  if (openHintsCount > 0) {
    statusParts.push(
      `• Offene Kanzlei-Hinweise: Wir haben noch ${openHintsCount} ungeklärte Spar-Chancen (${digest.openOwlHints.map((h) => h.title).join(', ')}).`,
    )
  } else {
    statusParts.push('• Kanzlei-Hinweise: Alle bekannten Musterlücken für dieses Steuerjahr sind geklärt.')
  }
  return statusParts
}

const reviewTurn: TopicHandler = ({ lower, digest }) => {
  if (!includesAny(lower, REVIEW_KEYWORDS)) return null
  return {
    replyText: `Das ist der gespeicherte Stand für ${digest.taxYear}. Originale und Abgabebereitschaft musst du noch prüfen.\n\n${reviewStatusLines(digest).join('\n')}\n\nNach [estg-9-1] und [estg-10b] empfehle ich, vor der Freigabe noch die offenen Spar-Chancen kurz zu klären.`,
    meta: {
      sources: ['estg-9-1', 'estg-10b'],
      choices:
        digest.openOwlHints.length > 0
          ? digest.openOwlHints.slice(0, 3).map((h) => `${h.title} klären`)
          : ['Homeoffice-Pauschale prüfen', 'Spenden prüfen', 'Fortbildungskosten prüfen'],
    },
  }
}

// 3. Spenden & Vorjahresvergleich (§ 10b EStG)
const DONATION_KEYWORDS = ['spende', 'zuwendung', 'gemeinnützig']

/** The stated amount, else the prior year's when the user asks to take it over; none is assumed. */
function donationAmount({ message, lower, digest }: RoutedMessage): Cents | null {
  const explicit = eurosNear(message, /spend|zuwendung|gemeinnützig/i)
  if (explicit) return explicit
  const prior = digest.priorYearComparison.donationsEur
  const reuse = lower.includes('vorjahr') && !lower.includes('prüfen') && !lower.includes('klären')
  return !hasCurrency(message) && reuse && prior ? centsFromEuro(prior) : null
}

function donationDraft({ digest, makeActionId }: RoutedMessage, cents: Cents): AdvisorFallbackTurn {
  const amount = expenseText('spenden-betrag', cents)
  const sim = simulateAdvisorFieldDelta(digest, 'interview', 'spenden-betrag', amount)
  return {
    replyText: `Zuwendungen an gemeinnützige Organisationen mindern nach [estg-10b] direkt dein zu versteuerndes Einkommen als Sonderausgaben (bis 300 € je Einzelspende reicht der Kontoauszug als vereinfachter Nachweis). Ich habe dir den Eintrag über ${formatEur(Number(amount))} vorbereitet:`,
    meta: {
      sources: ['estg-10b'],
      action: pendingDraft(makeActionId, {
        screen: 'interview',
        field: 'spenden-betrag',
        companionFields: { spenden: 'Ja' },
        label: 'Spenden & Zuwendungen (Sonderausgaben)',
        previousValue: sim.previousValue ? `${sim.previousValue} €` : '0 €',
        expectedPreviousValue: sim.previousValue,
        newValue: String(amount),
        ...simulatedDraftEffect(sim),
        reason: roundingNote(cents, amount) + 'Sonderausgabenabzug nach § 10b EStG mindert das zu versteuernde Einkommen ab dem ersten Euro über dem Pauschbetrag (36 €).',
        sourceId: 'estg-10b',
      }),
    },
  }
}

function donationQuestion(digest: CaseDigest): AdvisorFallbackTurn {
  const priorYearDonations = digest.priorYearComparison.donationsEur
  return {
    replyText: `${priorYearDonations !== null ? `Im Vorjahr hattest du ${formatEur(priorYearDonations)} Spenden angesetzt. ` : ''}Nach [estg-10b] senken Spenden an gemeinnützige Vereine, Stiftungen oder Hilfsorganisationen dein zu versteuerndes Einkommen schon ab 37 € direkt. Wie hoch waren deine Spenden im Steuerjahr ${digest.taxYear}?`,
    meta: {
      sources: ['estg-10b'],
      choices: [
        ...(priorYearDonations !== null ? [`Spende wie im Vorjahr (${formatEur(priorYearDonations)}) übernehmen`] : []),
        '120 € Spenden eintragen',
        '300 € Spenden eintragen',
      ],
    },
  }
}

const donationsTurn: TopicHandler = (routed) => {
  if (!includesAny(routed.lower, DONATION_KEYWORDS)) return null
  if (multipleAmounts(routed.message)) return { replyText: 'Welcher Betrag entfällt insgesamt auf Spenden? Nenne nur diesen Betrag, etwa „Spende 250 €“.', meta: { sources: ['estg-10b'] } }
  const amount = donationAmount(routed)
  if (amount) return donationDraft(routed, amount)
  if (hasCurrency(routed.message)) {
    return { replyText: askForAmount(routed.message, 'Spende 125,50 €'), meta: { sources: ['estg-10b'] } }
  }
  return donationQuestion(routed.digest)
}

// 4. Homeoffice-Tagespauschale (§ 4 Abs. 5 Nr. 6c EStG): drafts only the days the user stated (K1).
const HOME_OFFICE_KEYWORDS = ['homeoffice', 'home-office', 'arbeitszimmer', 'tagespauschale']

/** Work expenses from what the user entered, nothing assumed: an unknown distance counts as no commute. */
function statedWorkExpensesEur(digest: CaseDigest): number {
  const work = workAllowancesOf(digest)
  const training = digest.catalogExpenses.hasTraining ? (digest.catalogExpenses.trainingCostsEur ?? 0) : 0
  return (
    (work.commuteEur ?? 0) +
    (work.homeOfficeEur ?? 0) +
    training +
    furtherWorkExpensesEur(digest.catalogExpenses.workExpenses) +
    (digest.catalogExpenses.relocationCostsEur ?? 0)
  )
}

const homeOfficeLimits = ({ maxDays, maxAnnualEur }: TaxYearParameters['homeOffice']): string =>
  `höchstens ${maxDays} Tage = ${EUR.format(maxAnnualEur)} € im Jahr`

function homeOfficeUnknownYear(taxYear: number): AdvisorFallbackTurn {
  return {
    replyText: `Für das Steuerjahr ${taxYear} kenne ich die Homeoffice-Pauschale nicht, deshalb rechne ich hier nichts vor und trage nichts ein. Nach [estg-4-5-6c] zählt jeder Tag, an dem du überwiegend zu Hause gearbeitet hast; die Höhe hängt vom Jahr ab.`,
    meta: { sources: ['estg-4-5-6c'] },
  }
}

/** Without a day count the fallback asks, and names the year's maximum only as information (K1). */
function homeOfficeQuestion(digest: CaseDigest, homeOffice: TaxYearParameters['homeOffice']): AdvisorFallbackTurn {
  const { dailyRateEur: rate, maxDays } = homeOffice
  const known = digest.commuteAndWorkdays.homeOfficeDays
  const knownText = known !== null && known > 0 ? ` In deiner Akte stehen bisher ${known} Homeoffice-Tage (${EUR.format(Math.min(known, maxDays) * rate)} €).` : ''
  return {
    replyText: `Für jeden Tag, an dem du überwiegend zu Hause gearbeitet hast, gibt es nach [estg-4-5-6c] die Tagespauschale von ${rate} €, ganz ohne separates Arbeitszimmer (${homeOfficeLimits(homeOffice)}). Das Maximum von ${maxDays} Tagen gilt nur, wenn du wirklich an so vielen Tagen zu Hause gearbeitet hast.${knownText} An wie vielen Tagen warst du ${digest.taxYear} im Homeoffice? Schreib mir einfach die Zahl, z. B. „an 40 Tagen im Homeoffice“, dann trage ich genau das ein.`,
    meta: { sources: ['estg-4-5-6c'] },
  }
}

/** The sentence on the Arbeitnehmer-Pauschbetrag: whether the days still move the refund. */
function lumpSumSentence(digest: CaseDigest, withDays: CaseDigest, employeeLumpSum: number): string {
  if (digest.crossBorder.isCrossBorderCh) return ''
  const totalAfter = statedWorkExpensesEur(withDays)
  if (totalAfter <= employeeLumpSum) {
    return ` Mit deinen übrigen bisher erfassten Werbungskosten sind das rund ${EUR.format(totalAfter)} € – weniger als der Arbeitnehmer-Pauschbetrag von ${EUR.format(employeeLumpSum)} €, den das Finanzamt ohnehin ansetzt, deshalb ändert sich deine Erstattung dadurch kaum.`
  }
  if (statedWorkExpensesEur(digest) < employeeLumpSum) {
    return ` Ein Teil davon geht im Arbeitnehmer-Pauschbetrag von ${EUR.format(employeeLumpSum)} € auf, den das Finanzamt ohnehin ansetzt, deshalb wirkt nur der Betrag darüber.`
  }
  return ''
}

/**
 * With a day count the fallback drafts exactly those days on the commute mask (what the estimate
 * reads) and shows the computation. The draft carries no euro effect of its own: the API fills it
 * from the real estimate, or it stays open (K3).
 */
function homeOfficeDraft({ digest, makeActionId }: RoutedMessage, stated: number, params: TaxYearParameters): AdvisorFallbackTurn {
  const { dailyRateEur: rate, maxDays, maxAnnualEur } = params.homeOffice
  const days = Math.min(stated, maxDays)
  const allowanceEur = Math.min(days * rate, maxAnnualEur)
  const capped = stated > maxDays ? ` Du hast ${stated} Tage genannt; angesetzt werden höchstens ${maxDays}.` : ''
  const withDays = applyCandidateToDigest(digest, 'commute', 'homeOfficeDays', String(days))
  const commuteBefore = workAllowancesOf(digest).commuteEur
  const commuteAfter = workAllowancesOf(withDays).commuteEur
  const commuteText =
    commuteBefore !== null && commuteAfter !== null && commuteAfter < commuteBefore
      ? ' An Homeoffice-Tagen bist du nicht zur Arbeit gefahren, deshalb gilt die Entfernungspauschale nur noch für die übrigen Tage.'
      : ''
  const lumpSumText = lumpSumSentence(digest, withDays, params.lumpSums.employee)

  return {
    replyText: `Nach [estg-4-5-6c] gibt es für jeden Homeoffice-Tag ${rate} € (${homeOfficeLimits(params.homeOffice)}): ${days} Tage × ${rate} € = ${EUR.format(allowanceEur)} € Homeoffice-Pauschale.${capped}${commuteText}${lumpSumText} Ich habe dir genau diese ${days} Tage als Entwurf vorbereitet:`,
    meta: {
      sources: ['estg-4-5-6c'],
      action: pendingDraft(makeActionId, {
        screen: 'commute',
        field: 'homeOfficeDays',
        label: `Homeoffice-Tage: ${days}`,
        previousValue: readCurrentValueFromDigest(digest, 'commute', 'homeOfficeDays'),
        expectedPreviousValue: readCurrentValueFromDigest(digest, 'commute', 'homeOfficeDays'),
        newValue: String(days),
        beforeRefundEur: 0,
        afterRefundEur: 0,
        deltaEur: 0,
        effect: 'not-computable',
        effectHint: 'Die Wirkung rechnet die Schätzung deiner Steuererklärung aus, sobald sie dafür genug Angaben hat.',
        reason: `${days} Tage × ${rate} € = ${EUR.format(allowanceEur)} € Homeoffice-Pauschale, so wie du es genannt hast (§ 4 Abs. 5 Nr. 6c EStG).`,
        sourceId: 'estg-4-5-6c',
      }),
    },
  }
}

/** A business study and employee home-office days are different inputs. */
function businessStudy(taxYear: number): AdvisorFallbackTurn {
  const limits = valueForYear(STUDY_DEDUCTION_STEPS, taxYear)
  const alternative = limits.lumpSumEur !== null
    ? `Alternativ gilt am Mittelpunkt die Jahrespauschale von ${formatEur(limits.lumpSumEur)} für ein ganzes Jahr. Für jeden vollen Monat ohne die Voraussetzungen entfällt ein Zwölftel. Vergleiche beide Beträge und wähle nur eine Variante.`
    : `Ohne Mittelpunkt, aber ohne anderen verfügbaren Arbeitsplatz, sind höchstens ${formatEur(limits.noOtherWorkplaceCapEur!)} abziehbar.`
  return {
    replyText: [
      'Ist das abgetrennte, fast ausschließlich beruflich genutzte Arbeitszimmer der Mittelpunkt deiner gesamten Tätigkeit? Dann kannst du die anteiligen tatsächlichen Raumkosten ansetzen. Teile die Zimmerfläche durch die Wohnfläche und multipliziere den Anteil mit den gemeinsamen Wohnungskosten.',
      alternative + ' [estg-4-5-6b]',
      `Prüfe für die EÜR die tatsächlichen Zahlungseingänge ${taxYear}. Bei regelmäßig wiederkehrenden Zahlungen um den Jahreswechsel gelten Sonderregeln [estg-11-1]. Ich habe nichts gebucht.`,
    ].join('\n\n'),
    meta: { sources: ['estg-4-5-6b', 'estg-11-1'] },
  }
}

const homeOfficeTurn: TopicHandler = (routed) => {
  if (excludesOfficeAllowance(routed.message)) {
    return {
      replyText: 'Ich habe keinen Abzug für das Homeoffice vorbereitet. Für die Arbeitswege bleiben die tatsächlichen Fahrten wichtig. Prüfe bitte die Fahrtage für jeden Arbeitsort.',
      meta: { choices: [] },
    }
  }
  if (!includesAny(routed.lower, HOME_OFFICE_KEYWORDS)) return null
  const { digest } = routed
  // The rate, the maximum and the lump sum come only from the year's parameters; another year's are no stand-in.
  if (!isSupportedIncomeTaxYear(digest.taxYear)) return homeOfficeUnknownYear(digest.taxYear)
  if (routed.lower.includes('arbeitszimmer') && /eür|freiberuf|selbstst[äa]ndig|betriebsausgaben/.test(routed.lower)) {
    return businessStudy(digest.taxYear)
  }
  const params = getTaxYearParameters(digest.taxYear)
  const stated = statedHomeOfficeDays(routed.message)
  return stated === null ? homeOfficeQuestion(digest, params.homeOffice) : homeOfficeDraft(routed, stated, params)
}

// 5. Fortbildung, Dienstreisen & Verpflegungsmehraufwand (§ 9 Abs. 1 Nr. 4a & Abs. 4a EStG)
const TRAINING_KEYWORDS = ['fortbildung', 'kurs', 'zertifikat', 'konferenz', 'dienstreise', 'fahrtkosten', 'übernachtung', '8 std']
const TRAINING_DETAIL_KEYWORDS = ['8 std', 'übernachtung', 'online-kurs']

/**
 * With an amount the draft records what the training cost; without one it only notes that there
 * was a training, and promises no effect it cannot calculate (#476).
 */
function trainingDraft({ message, digest, makeActionId }: RoutedMessage): AdvisorFallbackTurn {
  const course = courseCosts(message)
  if (course.kind === 'clarify') {
    return {
      replyText: 'Wie hoch waren die Kursgebühr und der Zuschuss jeweils in Euro? War der Zuschuss steuerfrei oder wurde er als Arbeitslohn versteuert? Davon hängt der abziehbare Eigenanteil ab [estg-3c-1].',
      meta: { sources: ['estg-3c-1'] },
    }
  }
  if (course.kind !== 'draft') {
    if (multipleAmounts(message)) return { replyText: 'Welcher Betrag entfällt allein auf die Fortbildung? Bitte nenne den Eigenanteil in Euro.', meta: { sources: ['estg-9-1'] } }
    return { replyText: askForAmount(message, 'Kurs 1250,00 €'), meta: { sources: ['estg-9-1'] } }
  }
  const { cost: statedCosts, detail, reimbursed: reimbursement } = course
  if (statedCosts === 0) return { replyText: detail + 'Für die Kursgebühr bleibt kein eigener Aufwand [estg-3c-1].', meta: { sources: ['estg-3c-1'] } }
  const trainingField = statedCosts !== null ? 'fortbildung-kosten' : 'fortbildung'
  const trainingValue = statedCosts !== null ? expenseText(trainingField, statedCosts) : 'Ja'
  const sim = simulateAdvisorFieldDelta(digest, 'interview', trainingField, trainingValue)
  return {
    replyText: (detail ? detail.trimEnd() + ' [estg-3c-1] ' : '') + (statedCosts !== null
      ? 'Den selbst getragenen Betrag für die berufliche Fortbildung habe ich als Werbungskosten vorbereitet [estg-9-1]. Die Ausgaben und die Änderung der Steuer sind zwei unterschiedliche Beträge.'
      : 'Ich habe die Fortbildung vorgemerkt. Welche Kosten hast du selbst getragen? Fahrten [estg-9-1-4a] und Verpflegung bei einer Auswärtstätigkeit [estg-9-4a] prüfen wir getrennt.'),
    meta: {
      sources: statedCosts === null ? ['estg-9-1-4a', 'estg-9-4a'] : reimbursement ? ['estg-9-1', 'estg-3c-1'] : ['estg-9-1'],
      action: pendingDraft(makeActionId, {
        screen: 'interview',
        field: trainingField,
        ...(statedCosts !== null ? { companionFields: { fortbildung: 'Ja' } } : {}),
        label: statedCosts !== null ? 'Fortbildungskosten' : 'Berufliche Fortbildung vermerken',
        previousValue: statedCosts !== null ? sim.previousValue : digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein',
        expectedPreviousValue: sim.previousValue,
        newValue: trainingValue,
        ...simulatedDraftEffect(sim),
        reason: detail + (statedCosts ? roundingNote(statedCosts, trainingValue) : '') + 'Beruflich veranlasste Fortbildung als Werbungskosten nach § 9 Abs. 1 EStG.',
        sourceId: 'estg-9-1',
      }),
    },
  }
}

function trainingQuestion(): AdvisorFallbackTurn {
  return {
    replyText: 'Was hast du für die berufliche Fortbildung selbst gezahlt? Gab es eine Erstattung? Bei einer Auswärtstätigkeit prüfen wir Fahrtkosten [estg-9-1-4a] und Verpflegungspauschalen [estg-9-4a] getrennt.',
    meta: {
      sources: ['estg-9-1-4a', 'estg-9-4a'],
      choices: ['Mehr als 8 Std. unterwegs (ohne Übernachtung)', 'Mit Übernachtung, selbst bezahlt', 'Online-Kurs von zu Hause (350 €)'],
    },
  }
}

const trainingTurn: TopicHandler = (routed) => {
  if (!includesAny(routed.lower, TRAINING_KEYWORDS) || /fahrtkosten/i.test(routed.message) && /zur arbeit|arbeitsweg/i.test(routed.message)) return null
  const hasDetails = includesAny(routed.lower, TRAINING_DETAIL_KEYWORDS) || hasCurrency(routed.message)
  return hasDetails ? trainingDraft(routed) : trainingQuestion()
}

// 6. Arbeitsmittel, Laptop, Hardware, Berufskleidung (§ 9 Abs. 1 Nr. 6 EStG)
const WORK_TOOL_KEYWORDS = [
  'laptop',
  'monitor',
  'computer',
  'hardware',
  'arbeitsmittel',
  'berufskleidung',
  'werkzeug',
  'rein beruflich',
  'hälftig beruflich',
]
const USAGE_SHARE_KEYWORDS = ['rein beruflich', 'hälftig beruflich', '100 %', '90 %', '50 %', 'fachliteratur']

function workToolsDraft({ digest, makeActionId }: RoutedMessage): AdvisorFallbackTurn {
  const sim = simulateAdvisorFieldDelta(digest, 'interview', 'fortbildung', 'Ja')
  return {
    replyText: `Nach [estg-9-1-6] (und dem BMF-Schreiben zur 1-jährigen Nutzungsdauer für Computerhardware und Software) kannst du den beruflichen Nutzungsanteil sofort im Anschaffungsjahr voll als Werbungskosten abziehen. Zusammen mit deinen übrigen Werbungskosten zählt jeder Euro über dem Arbeitnehmer-Pauschbetrag von 1.230 € ([estg-9-1]).`,
    meta: {
      sources: ['estg-9-1-6', 'estg-9-1'],
      action: pendingDraft(makeActionId, {
        screen: 'interview',
        field: 'fortbildung',
        label: 'Berufliche Arbeitsmittel & Fortbildung in Anlage N berücksichtigen',
        previousValue: digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein',
        expectedPreviousValue: sim.previousValue,
        newValue: 'Ja',
        ...simulatedDraftEffect(sim),
        reason: 'Sofortabschreibung beruflicher Arbeitsmittel nach § 9 Abs. 1 Satz 3 Nr. 6 EStG.',
        sourceId: 'estg-9-1-6',
      }),
    },
  }
}

function workToolsQuestion(): AdvisorFallbackTurn {
  return {
    replyText: `Computerhardware, Software und Arbeitsmittel bis 800 € netto (952 € brutto) kannst du nach [estg-9-1-6] im Kaufjahr sofort absetzen — entscheidend für das Finanzamt ist der **berufliche Nutzungsanteil**. Wie nutzt du die Anschaffung?`,
    meta: {
      sources: ['estg-9-1-6'],
      choices: ['Rein beruflich (90–100 %), ca. 1.200 €', 'Hälftig beruflich/privat (50 %), ca. 1.000 €', 'Fachliteratur & Arbeitsmittel (250 €)'],
    },
  }
}

const workToolsTurn: TopicHandler = (routed) => {
  if (!includesAny(routed.lower, WORK_TOOL_KEYWORDS)) return null
  return includesAny(routed.lower, USAGE_SHARE_KEYWORDS) ? workToolsDraft(routed) : workToolsQuestion()
}

// 7. Beruflicher Umzug (§ 9 Abs. 1 EStG): only with the amount that belongs to the move.
function relocationDraft({ digest, makeActionId }: RoutedMessage, cents: Cents): AdvisorFallbackTurn {
  const amount = expenseText('umzug-kosten', cents)
  const sim = simulateAdvisorFieldDelta(digest, 'interview', 'umzug-kosten', amount)
  return {
    replyText: `Ein beruflich veranlasster Umzug (z. B. Jobwechsel oder Verkürzung des täglichen Arbeitswegs um mindestens eine Stunde) ist nach [estg-9-1] in voller Höhe als Werbungskosten absetzbar. Ich habe den Ansatz über ${formatEur(Number(amount))} vorbereitet:`,
    meta: {
      sources: ['estg-9-1'],
      action: pendingDraft(makeActionId, {
        screen: 'interview',
        field: 'umzug-kosten',
        companionFields: { umzug: 'Ja' },
        label: 'Berufliche Umzugskosten (Anlage N)',
        previousValue: sim.previousValue ? `${sim.previousValue} €` : '0 €',
        expectedPreviousValue: sim.previousValue,
        newValue: String(amount),
        ...simulatedDraftEffect(sim),
        reason: roundingNote(cents, amount) + 'Werbungskostenabzug für beruflich veranlasste Umzugskosten (§ 9 Abs. 1 EStG).',
        sourceId: 'estg-9-1',
      }),
    },
  }
}

const relocationTurn: TopicHandler = (routed) => {
  if (!/umzug|umgezogen/i.test(routed.message)) return null
  if (/privat|nicht beruflich/i.test(routed.message) || (routed.lower.includes('umgezogen') && !/beruflich|job|stelle|arbeitgeber|versetz/i.test(routed.message))) {
    return { replyText: 'War der Umzug beruflich veranlasst? Falls ja, nenne bitte deine selbst bezahlten Kosten, etwa „Beruflicher Umzug 1800 €“.', meta: { sources: ['estg-9-1'] } }
  }
  if (multipleAmounts(routed.message)) return { replyText: 'Wie hoch sind deine selbst bezahlten beruflichen Umzugskosten insgesamt in Euro? Schreib zum Beispiel „Umzug 1500 €“.', meta: { sources: ['estg-9-1'] } }
  const text = routed.message.replace(/,\s*(?:kosten\b|das hat\b)/i, ' ')
  const amount = eurosNear(text, /umzug|umgezogen/i)
  if (amount) return relocationDraft(routed, amount)
  return hasCurrency(routed.message)
    ? { replyText: askForAmount(routed.message, 'Umzug 1250,00 €'), meta: { sources: ['estg-9-1'] } }
    : null
}

// 8. Pendlerpauschale / Arbeitsweg (§ 9 Abs. 1 EStG): only with a distance; without one the next topics answer.
const COMMUTE_KEYWORDS = ['arbeitsweg', 'pendler', 'kilometer', 'entfernung', 'zur arbeit']

function chooseWorkplace(): AdvisorFallbackTurn {
  return { replyText: 'Es gibt zwei Arbeitswege. Bitte ändere die Entfernung unter „Arbeitsweg“ beim passenden Arbeitsort.', meta: {} }
}

function commuteDraft({ digest, makeActionId, message }: RoutedMessage, km: number): AdvisorFallbackTurn {
  const ways = digest.commuteAndWorkdays.storedWays
  if (ways === 2) return chooseWorkplace()
  if (/zweite[nrsm]? (?:arbeitsweg|arbeitsort)|2\. (?:arbeitsweg|arbeitsort)/i.test(message)) return { replyText: 'Bitte ergänze unter „Arbeitsweg“ den zweiten Arbeitsort mit Zeitraum und Strecke.', meta: {} }
  const screen = 'commute'
  const field = 'oneWayKm'
  const sim = simulateAdvisorFieldDelta(digest, screen, field, String(km))
  return {
    replyText: `Bitte prüfe, ob ${km} km die einfache Strecke zur Arbeit sind [estg-9-1].` +
      (ways ? '' : ' Ergänze unter „Arbeitsweg“ noch die Fahrtage und das Verkehrsmittel.'),
    meta: {
      sources: ['estg-9-1'],
      action: pendingDraft(makeActionId, {
        screen,
        field,
        label: 'Einfacher Arbeitsweg (Entfernungspauschale)',
        previousValue: sim.previousValue ? `${sim.previousValue} km` : 'Nicht erfasst',
        expectedPreviousValue: sim.previousValue,
        newValue: String(km),
        ...simulatedDraftEffect(sim),
        reason: 'Für die Entfernungspauschale zählen die einfache Strecke und die tatsächlichen Fahrtage.',
        sourceId: 'estg-9-1',
      }),
    },
  }
}

/** A question about the current estimate must not become a proposed change to the distance. */
function commuteReview({ digest, lower }: Pick<RoutedMessage, 'digest' | 'lower'>): AdvisorFallbackTurn | null {
  if (/\bwenn\b|\bwürde|\bfalls\b/.test(lower)) return null
  if (!/arbeitsweg|pendlerpauschale|entfernungspauschale/.test(lower) || !/schätz|berücksichtig|berechnet|eingerechnet|angesetzt|prognose/.test(lower)) return null
  const route = digest.commuteAndWorkdays
  const saved = route.savedAllowance
  const meta: AdvisorMessageMeta = { sources: ['estg-9-1'] }
  if (lower.match(/\b20\d{2}\b/g)?.some(year => Number(year) !== digest.taxYear)) {
    return { replyText: `Geöffnet ist ${digest.taxYear}. Bitte wechsle für den Arbeitsweg ins gewünschte Steuerjahr.`, meta: {} }
  }
  if (!saved) {
    if (route.storedWays === 2) return { replyText: 'Bitte prüfe unter „Arbeitstage & Weg“ beide Strecken mit Zeitraum, Verkehrsmittel und Fahrtagen.', meta }
    if (route.distanceKm != null && route.meansOfTransport?.transport === null) {
      return { replyText: 'Deine Entfernung ist gespeichert. Wähle unter „Arbeitstage & Weg“ dein Verkehrsmittel, damit die Entfernungspauschale in die Schätzung einfließt.', meta }
    }
    return { replyText: 'Für die Entfernungspauschale fehlen mir vollständige Angaben. Prüfe unter „Arbeitstage & Weg“ die einfache Strecke, das Verkehrsmittel und die Fahrtage.', meta }
  }
  const distance = route.storedWays === 2 ? 'Beide Arbeitswege zusammen' : `Dein Arbeitsweg mit ${route.distanceKm} km einfacher Strecke`
  const days = saved.commuteDays === 1 ? '1 Fahrtag' : `${saved.commuteDays} Fahrtage`
  const home = saved.homeOfficeCents > 0 ? ` und ${formatEur(euroFromCents(saved.homeOfficeCents))} für Homeoffice` : ''
  return {
    replyText: `${distance} · ${days}. Daraus ergeben sich ${formatEur(euroFromCents(saved.commuteCents))} Entfernungspauschale${home}. Diese Werbungskosten werden mit dem Arbeitnehmer-Pauschbetrag verglichen [estg-9-1].`,
    meta,
  }
}

const commuteTurn: TopicHandler = (routed) => {
  if (!includesAny(routed.lower, COMMUTE_KEYWORDS)) return null
  const km = extractKilometers(withoutCalendarDates(routed.message))
  if (km !== null) return commuteDraft(routed, km)
  return /\d/.test(routed.message)
    ? { replyText: 'Wie lang ist der einfache Arbeitsweg? Bitte gib die Entfernung in vollen Kilometern an, zum Beispiel 24 km.', meta: { sources: ['estg-9-1'] } }
    : null
}

// 9. Schweizer Grenzgänger (CH-Lohnausweis / Anlage N-Gre)
const CROSS_BORDER_KEYWORDS = ['schweiz', 'grenzgänger', 'lohnausweis', 'krankentaggeld', 'krankentagegeld', 'ktg', 'krankenkasse', 'krankenversicherung', 'kvg']

function crossBorderDraft({ digest, makeActionId }: RoutedMessage, chfAmount: string): AdvisorFallbackTurn {
  const sim = simulateAdvisorFieldDelta(digest, 'chLohnausweis', 'krankenkasseChf', String(chfAmount))
  return {
    replyText: 'Ich habe ' + formatChf(Number(chfAmount)) + ' für deine Schweizer Grundversicherung vorbereitet [estg-10-1-3]. Bitte prüfe, ob der Betrag nur deine eigenen Beiträge zur Grundversicherung enthält.',
    meta: {
      sources: ['estg-10-1-3'],
      action: pendingDraft(makeActionId, {
        screen: 'chLohnausweis',
        field: 'krankenkasseChf',
        label: 'Schweizer Krankenversicherung (CHF)',
        previousValue: sim.previousValue ? `${sim.previousValue} CHF` : 'Nicht erfasst',
        expectedPreviousValue: sim.previousValue,
        newValue: String(chfAmount),
        ...simulatedDraftEffect(sim),
        reason: 'Berücksichtigung der Basis-Krankenversicherung für Grenzgänger in der Anlage Vorsorgeaufwand / N-Gre.',
        sourceId: 'estg-10-1-3',
      }),
    },
  }
}

function crossBorderQuestion(): AdvisorFallbackTurn {
  return {
    replyText: 'Welchen Posten aus deinem Schweizer Lohnausweis oder deiner Krankenversicherung möchtest du prüfen?',
    meta: {
      sources: ['estg-10-1-3'],
      choices: ['Krankenkasse prüfen', 'Homeoffice-Pauschale prüfen', 'Erklärung vor Abgabe prüfen'],
    },
  }
}

const crossBorderTurn: TopicHandler = (routed) => {
  if (!includesAny(routed.lower, CROSS_BORDER_KEYWORDS) && routed.activeScreen !== 'chLohnausweis') return null
  if (/tag(?:e)?geld|\bktg\b/i.test(routed.message)) {
    return { replyText: 'Meinst du die Prämie für die Krankentaggeldversicherung oder eine Auszahlung während einer Krankheit? Ich habe den Betrag nicht als Beitrag zur Grundversicherung eingetragen.', meta: { sources: [] } }
  }
  const topic = /krankenkasse|krankenversicherung|\bkvg\b/i
  if (!topic.test(routed.message)) return crossBorderQuestion()
  if (multipleAmounts(routed.message) || /verbillig|zusch[uü]ss|subvention|\bipv\b|erstatt|rückzahl/i.test(routed.message)) {
    return { replyText: 'Wie viel hast du nach Abzug von Zuschüssen, Prämienverbilligungen und Erstattungen selbst für die Grundversicherung gezahlt? Bitte nenne den Eigenanteil in CHF, etwa „KVG 3600 CHF“.', meta: { sources: ['estg-10-1-3'] } }
  }
  const amount = moneyNear(routed.message, topic)
  if (amount && 'rappen' in amount && amount.rappen > 0 && !/zusatz/i.test(routed.message)) {
    return crossBorderDraft(routed, majorText(amount.rappen))
  }
  return {
    replyText: 'Wie hoch waren deine eigenen Beiträge zur Schweizer Grundversicherung (KVG) in CHF? Lass Zusatzversicherungen und Taggeld bitte weg. Nenne zum Beispiel „KVG 1234,50 CHF“.',
    meta: { sources: ['estg-10-1-3'] },
  }
}

// 10. Kinder & Kinderbetreuung (§ 10 Abs. 1 Nr. 5 EStG)
const CHILDREN_KEYWORDS = ['kind', 'kita', 'betreuung']

function childrenAnswer(): AdvisorFallbackTurn {
  return {
    replyText: `Für jedes erfasste Kind prüft das Finanzamt automatisch die Günstigerprüfung zwischen gezahltem Kindergeld und den Kinderfreibeträgen. Zusätzlich sind Kinderbetreuungskosten (Kita, Tagesmutter, Hort bis 14 Jahre) nach [estg-10-1-5] zu 80 % (bis 4.800 € je Kind) als Sonderausgaben abziehbar, sofern du per Überweisung gezahlt hast.`,
    meta: {
      sources: ['estg-10-1-5'],
      choices: ['Homeoffice-Pauschale prüfen', 'Spenden aus dem Vorjahr prüfen', 'Erklärung vor Abgabe prüfen'],
    },
  }
}

const childrenTurn: TopicHandler = ({ lower, activeScreen }) =>
  includesAny(lower, CHILDREN_KEYWORDS) || activeScreen === 'kind' ? childrenAnswer() : null

// 11. Default contextual advisor response
function generalAnswer(digest: CaseDigest): AdvisorFallbackTurn {
  const office = digest.commuteAndWorkdays.claimHomeOffice !== false
  return {
    replyText: `Welche Ausgaben hattest du ${digest.taxYear}? Du kannst mir zum Beispiel ${office ? 'Homeoffice-Tage ([estg-4-5-6c]), ' : ''}Fortbildungen ([estg-9-1-4a]), Arbeitsmittel ([estg-9-1-6]) oder Spenden ([estg-10b]) nennen. Wenn die Angaben reichen, schätze ich die Steuerwirkung.`,
    meta: {
      sources: office ? ['estg-4-5-6c', 'estg-9-1-6', 'estg-10b'] : ['estg-9-1-6', 'estg-10b'],
      choices: ['Homeoffice-Pauschale (6 €/Tag) prüfen', 'Fortbildung & Reisekosten klären', 'Erklärung vor Abgabe prüfen'],
    },
  }
}

const bookingTurn: TopicHandler = ({ message, digest }) => {
  if (bookingRequest(message, digest.taxYear) !== 'current') return null
  return {
    replyText: `Wähle „Betrieb für ${digest.taxYear} öffnen“, dann „Buch“ und „Beleg hochladen“. Lade die einzelne Rechnung hoch und prüfe Datum, Belegnummer, Betrag und Konten. Erst mit „Buchen“ bestätigst du den Eintrag. Aus einer Jahressumme erstelle ich keine Einzelbuchung.`,
    meta: { sources: [] },
  }
}

// The open file knows its year even during an outage. Match only a status question,
// never a request to allocate an expense or change years.
const activeYearTurn: TopicHandler = ({ lower, digest }) => {
  const question = lower.trim().replace(/\s+/gu, ' ').replace(/\? (?:bitte antworte kurz|antworte nur mit der jahreszahl)\.?$/u, '?')
  const openFile = /^welches steuerjahr ist (?:in meiner steuerakte )?(?:(?:aktuell|gerade|jetzt) )?(?:aktiv|geöffnet|ausgewählt)\??$/u
  const currentYear = /^in welchem steuerjahr (?:sind wir|bin ich)(?: gerade| jetzt| aktuell)?\??$/u
  return openFile.test(question) || currentYear.test(question) ? { replyText: String(digest.taxYear), meta: {} } : null
}

/** The topics in the order they are tried; the first that answers wins. */
const TOPIC_HANDLERS: readonly TopicHandler[] = [
  boundaryTurn,
  clarifySwissStatus,
  bookingTurn,
  reviewTurn,
  donationsTurn,
  commuteReview,
  homeOfficeTurn,
  trainingTurn,
  workToolsTurn,
  relocationTurn,
  commuteTurn,
  crossBorderTurn,
  childrenTurn,
  activeYearTurn,
]

function evaluateOwnTurn(input: {
  readonly message: string
  readonly activeScreen?: Screen | undefined
  readonly digest: CaseDigest
  readonly actionIdFactory?: (() => string) | undefined
}): AdvisorFallbackTurn {
  const routed: RoutedMessage = {
    message: input.message,
    lower: input.message.toLowerCase(),
    activeScreen: input.activeScreen,
    digest: input.digest,
    makeActionId: input.actionIdFactory ?? (() => `act-${Date.now()}`),
  }
  for (const handler of TOPIC_HANDLERS) {
    const answer = handler(routed)
    if (answer !== null) return answer
  }
  return generalAnswer(input.digest)
}

// The only local rule for B accepts a single explicitly attributed distance. Never
// retarget an A draft: its previous value and simulation would belong to A.
function spouseCommute(message: string, household: AdvisorHousehold | undefined, makeId: () => string): AdvisorFallbackTurn | null {
  const label = 'Einfacher Arbeitsweg · Person B'
  if (!household?.personB?.recordable || !household.personB.aliases?.length ||
      !checkDraftPerson(household, 'B', 'commute', 'oneWayKm', label).ok) return null
  const text = message.toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/^wir sind (?:gemeinsam|zusammen) veranlagt[.,] /, '')
    .replace(/[.,] bitte (?:erfasse|übernimm) den arbeitsweg für person b[.!]?$/, '')
  const match = /^person b (?:fährt|pendelt) ([1-9]\d{0,2}) ?(?:km|kilometer) (?:zur arbeit|einfach)[.!]?$/.exec(text)
    ?? /^person b:? (?:einfacher )?arbeitsweg:? ([1-9]\d{0,2}) ?(?:km|kilometer)[.!]?$/.exec(text)
  const km = match?.[1]
  if (!km) return null
  if (household.personB.figures?.twoWays) return chooseWorkplace()
  const previous = household.personB.figures?.commuteKm
  return {
    replyText: 'Bitte prüfe, ob ' + km + ' km die einfache Strecke zur Arbeit für Person B sind.',
    meta: {
      sources: ['estg-9-1'],
      action: pendingDraft(makeId, {
        screen: 'commute', field: 'oneWayKm', person: 'B', label,
        previousValue: previous == null ? null : String(previous) + ' km', newValue: km,
        effect: 'not-computable', beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0,
        reason: 'Prüfe für Person B die einfache Entfernung und die kürzeste Straßenverbindung.',
        sourceId: 'estg-9-1',
      }),
    },
  }
}

/** Other people's figures never go into the user's own fields. */
export function evaluateAdvisorTurn(input: Parameters<typeof routeTurn>[0]): AdvisorFallbackTurn {
  const turn = routeTurn(input)
  const { choices } = turn.meta
  if (!choices?.length) return turn
  return { ...turn, meta: { ...turn.meta, choices: advisorChoices(choices, input.message, input.digest) } }
}

function routeTurn(input: {
  readonly household?: AdvisorHousehold | undefined
  readonly message: string
  readonly activeScreen?: Screen | undefined
  readonly digest: CaseDigest
  readonly actionIdFactory?: (() => string) | undefined
}): AdvisorFallbackTurn {
  if (!mentionsOtherPerson(input.message)) return evaluateOwnTurn(input)
  const boundary = routeAdvisorBoundary(input.message, input.digest)
  if (boundary) return boundary
  const commute = spouseCommute(input.message, input.household, input.actionIdFactory ?? (() => 'act-' + Date.now()))
  if (commute) return commute
  if (/\b(?:km|kilometer|arbeitsweg)\b/i.test(input.message)) {
    if (/\b(?:kind|kinder|sohn|tochter|schule|schulweg)\b/i.test(input.message)) {
      return { replyText: 'Geht es um einen Schulweg oder eine andere Fahrt deines Kindes? Ich habe die Strecke nicht als deinen Arbeitsweg eingetragen.', meta: { sources: [] } }
    }
    return {
      replyText: 'Bitte gib die einfachen Arbeitswege getrennt an und nenne jeweils die Person. Schreib zum Beispiel „Person B fährt 24 km zur Arbeit.“ Ich habe keine Strecke eingetragen.',
      meta: { sources: ['estg-9-1'] },
    }
  }
  const turn = evaluateOwnTurn(input)
  if (turn.meta.action === undefined && turn.meta.twoPaths === undefined) return turn
  return {
    replyText:
      'Die Angabe kann zu Person B oder einem Kind gehören. Damit sie nicht in deinen eigenen Feldern landet, habe ich nichts eingetragen. Öffne den passenden Bereich für die Person und prüfe dort die Angabe.',
    meta: { sources: turn.meta.sources ?? [] },
  }
}
