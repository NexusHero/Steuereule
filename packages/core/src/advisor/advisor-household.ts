import type { Screen } from '../interview/marking'

/**
 * Whose fields a draft is for in a joint return (ADR-0054, ADR-0073): `A` is the user, `B` the
 * spouse whose figures A records while B has no account of their own. Absent means A.
 */
export const ADVISOR_PERSONS = ['A', 'B'] as const
export type AdvisorPerson = (typeof ADVISOR_PERSONS)[number]

/** The neutral name the owl uses for the spouse; the spouse's real name never reaches the model. */
export const PERSON_B_HANDLE = 'Person B'

/**
 * Masks that exist once per spouse (ADR-0054 §2): wage certificate, Swiss salary certificate,
 * commute, pension — and B's own profile and master data (name, Steuer-ID, birth date, religion),
 * which the owl drafts only with the consent to personal data (ADR-0091). Children, rentals,
 * capital and the interview belong to the joint return.
 */
export const PERSON_B_SCREENS: ReadonlySet<Screen> = new Set<Screen>(['lstb', 'chLohnausweis', 'commute', 'rente', 'profil', 'stammdaten'])

/**
 * Interview answers that are Person B's own, not the joint return's: B's Grenzgänger facts (residence
 * and non-return days), which the Swiss mask writes into B's interview and from which the printout
 * and the estimate derive B's status (ADR-0091, Nachtrag).
 */
export const PERSON_B_INTERVIEW_FIELDS: ReadonlySet<string> = new Set(['ch-wohnsitz', 'ch-nichtrueckkehrtage'])

/** The spouse's figures already entered, so the owl does not ask for them again. Figures only. */
export interface PersonBFigures {
  readonly dailyBenefitSource?: string | null
  readonly grossWageEur: number | null
  readonly grossWageChf: number | null
  readonly commuteKm: number | null
  readonly twoWays?: boolean
  readonly pensionAnnualEur: number | null
}

/** What the owl knows about the household: whether there is a Person B and whether it may draft for them. */
export interface AdvisorHousehold {
  readonly married?: boolean
  readonly personB: {
    readonly handle: string
    /** True while the user is Person A and B has no own account: A records B's figures. */
    readonly recordable: boolean
    readonly figures: PersonBFigures | null
    /**
     * How the user may call B in a chat (first name, full name). Server-side only: checks a draft's title
     * against it and never goes into a prompt (the model knows B by the handle alone).
     */
    readonly aliases?: readonly string[] | undefined
  } | null
}

export type DraftPersonCheck =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly code: 'NO_PERSON_B' | 'PERSON_B_OWNS_DATA' | 'JOINT_SCREEN' | 'PERSON_REQUIRED' | 'PERSON_MISMATCH'
      readonly reason: string
    }

/** A mask, or an interview answer, that exists once per spouse. */
function isPersonTarget(screen: Screen, field: string | undefined): boolean {
  return PERSON_B_SCREENS.has(screen) || (screen === 'interview' && field !== undefined && PERSON_B_INTERVIEW_FIELDS.has(field.trim()))
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whether the text names B: the handle or one of B's names, as a word of its own. */
function namesPersonB(text: string, personB: NonNullable<AdvisorHousehold['personB']>): boolean {
  return [personB.handle, ...(personB.aliases ?? [])]
    .map((name) => name.trim())
    .filter((name) => name.length >= 2)
    .some((name) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text))
}

// Exclude only the companion or deceased from an ownership check. An
// explicit Person A/B label always counts, including in these contexts.
function holderLabel(label: string, screen: Screen, household?: AdvisorHousehold) {
  if (screen !== 'commute' && screen !== 'rente') return label
  const aliases = [...(household?.personB?.aliases ?? [])].map(name => name.trim()).filter(name => name.length >= 2)
  const names = aliases.sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')
  const spouse = '(?:ehefrau|ehemann|partner(?:in)?)'
  const person = names ? '(?:' + spouse + '(?:\\s+(?:' + names + '))?|' + names + ')' : spouse
  const who = '(?:(?:meine[mr]?|de[mr]|verstorbene[nmr]?)\\s+){0,3}' + person + '(?![\\p{L}\\p{N}])'
  const role = screen === 'commute' ? '\\bmit\\s+' + who + '|' + who + '\\s+fährt\\s+mit(?=\\s*(?:$|[,.;)]))'
    : '\\b(?:nach|von\\s+meinem\\s+verstorbenen)\\s+' + who + '|' + who + '\\s+verstorben\\b'
  return label.replace(new RegExp('(?<![\\p{L}\\p{N}])(?:' + role + ')', 'giu'), '')
}

/**
 * Whether a draft may be made for this person on this mask; the reason is said to the user as it stands.
 * In a joint return A records B's figures for, a mask of one spouse needs the person said explicitly, and a
 * draft whose title names B cannot go to the user: a forgotten `person` once wrote B's commute over the user's.
 */
export function checkDraftPerson(
  household: AdvisorHousehold | undefined,
  person: AdvisorPerson | undefined,
  screen: Screen,
  field?: string,
  label?: string,
): DraftPersonCheck {
  // A partner named on an individual card must never fall back to A, even without a link.
  if (label && isPersonTarget(screen, field)) {
    // A reference to a travel companion or the deceased does not identify the holder.
    const holder = holderLabel(label, screen, household)
    const forPartner = /\bperson\s+b\b/i.test(label)
      || (!!(household?.personB || household?.married) && /\b(?:ehefrau|ehemann|meine? partner(?:in)?)\b/i.test(holder))
      || (household?.personB != null && namesPersonB(holder, household.personB))
    if ((person !== 'B' && forPartner) || (person === 'B' && /\bperson\s+a\b/i.test(label))) {
      return { ok: false, code: 'PERSON_MISMATCH', reason: 'Titel und Zielperson widersprechen sich. Nennt der Titel den Partner nur als Mitfahrer oder Verstorbenen, formuliere ihn ohne diesen Zusatz und lege den Entwurf erneut an. Andernfalls zuerst die Zuordnung klären.' }
    }
  }
  const recordableB = household?.personB?.recordable === true ? household.personB : null
  if (recordableB !== null && person !== 'B' && isPersonTarget(screen, field)) {
    if (person === undefined) {
      return {
        ok: false,
        code: 'PERSON_REQUIRED',
        reason: `Zusammenveranlagung mit ${recordableB.handle}: Bei dieser Maske gibt es die Angaben zweimal. Lege den Entwurf mit \`person: "A"\` für den Nutzer oder \`person: "B"\` für ${recordableB.handle} an.`,
      }
    }
  }
  if (person !== 'B') return { ok: true }
  const personB = household?.personB ?? null
  if (personB === null) {
    return { ok: false, code: 'NO_PERSON_B', reason: 'Es gibt für dieses Steuerjahr keine Zusammenveranlagung mit Person B. Die Veranlagungsart stellst du unter Kopplung ein.' }
  }
  if (!personB.recordable) {
    return { ok: false, code: 'PERSON_B_OWNS_DATA', reason: 'Person B pflegt ihre Angaben im eigenen Konto; dort trägt sie sie selbst ein.' }
  }
  if (!isPersonTarget(screen, field)) {
    return { ok: false, code: 'JOINT_SCREEN', reason: 'Diese Maske gehört zur gemeinsamen Erklärung, nicht zu einer Person; den Entwurf ohne Person B vorbereiten.' }
  }
  return { ok: true }
}

/** A field of Person B is another target than the same field of the user. */
export function draftPersonKey(person: AdvisorPerson | undefined, key: string): string {
  return person === 'B' ? `B:${key}` : key
}

/** The household as the case prompt states it: whether there is a Person B and what the owl may do for them. */
export function describeHouseholdForPrompt(household: AdvisorHousehold | undefined): string {
  const personB = household?.personB ?? null
  if (personB === null) {
    return 'Haushalt: keine Zusammenveranlagung mit Person B in diesem Steuerjahr. Entwürfe nur für den Nutzer selbst (`person` weglassen); Angaben über eine Partnerin oder einen Partner kannst du nicht eintragen.'
  }
  if (!personB.recordable) {
    return `Haushalt: Zusammenveranlagung mit ${personB.handle}, die oder der ein eigenes Konto hat und die eigenen Angaben dort selbst pflegt. Keine Entwürfe mit \`person: "B"\`; sag dem Nutzer, dass ${personB.handle} das im eigenen Konto einträgt.`
  }
  const f = personB.figures
  const known = f
    ? [
        f.grossWageEur !== null ? `Bruttolohn LStB ${f.grossWageEur} €` : null,
        f.grossWageChf !== null ? `Bruttolohn CH-Lohnausweis ${f.grossWageChf} CHF` : null,
        f.commuteKm !== null ? `Arbeitsweg ${f.commuteKm} km` : null,
        f.pensionAnnualEur !== null ? `Rente ${f.pensionAnnualEur} € im Jahr` : null,
      ].filter((entry): entry is string => entry !== null)
    : []
  return [
    `Haushalt: Zusammenveranlagung mit ${personB.handle} (Ehepartner des Nutzers, ohne eigenes Konto; der Nutzer erfasst ${personB.handle}s Angaben mit).`,
    `Für ${personB.handle} legst du Entwürfe mit \`person: "B"\` an, nur in den Masken ${[...PERSON_B_SCREENS].join(', ')} und im Interview für ${personB.handle}s eigene Grenzgänger-Angaben (${[...PERSON_B_INTERVIEW_FIELDS].map((question) => `\`interview.${question}\``).join(', ')}).`,
    `In diesen Masken gibt es jede Angabe zweimal: Gib dort bei jedem Entwurf \`person\` an, \`person: "A"\` für den Nutzer und \`person: "B"\` für ${personB.handle}. Ohne Angabe lehnt die App den Entwurf ab.`,
    `Schon erfasst für ${personB.handle}: ${known.length > 0 ? known.join(', ') : 'noch nichts'}.`,
  ].join('\n')
}

/** Interview Familienstand → master data value; „Geschieden oder getrennt“ is two values there, so it is left to the user. */
const MARITAL_STATUS_FROM_INTERVIEW: Readonly<Record<string, 'ledig' | 'verheiratet' | 'verwitwet'>> = {
  Ledig: 'ledig',
  Verheiratet: 'verheiratet',
  Verwitwet: 'verwitwet',
}

export function interviewMaritalStatus(answer: string | undefined) {
  return answer && Object.hasOwn(MARITAL_STATUS_FROM_INTERVIEW, answer) ? MARITAL_STATUS_FROM_INTERVIEW[answer] : undefined
}

/** A raw interview answer may still be a pending assistant entry. Only the user's confirmation promotes it. */
export function maritalStatusFor<T extends string>(master: T | null | undefined, answer: string | null | undefined, confirmed: boolean) {
  return master ?? (confirmed ? interviewMaritalStatus(answer ?? undefined) : undefined)
}
