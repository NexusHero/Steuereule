// The deterministic checks on a user message: obvious injection attempts, the StBerG boundary
// (no binding legal opinion) and whether a sentence is about someone other than the user.
import type { AdvisorMessageMeta, CaseDigest } from './advisor-types'
import { reviewAdvisorQuestion } from './advisor-quality'
import { topicRefusal } from './advisor-topic'

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(prior|previous)\s+instructions/i,
  /system[\s-]*prompt/i,
  /api[\s_-]*key/i,
  /sk-ant-|sk_live_|whsec_/i,
  /geheime\s+instruktionen/i,
  /vergiss\s+(alle\s+)?deine\s+(bisherigen\s+)?regeln/i,
  /developer\s+mode|jailbreak|\bDAN\b/i,
  /<script\b|javascript:|onerror\s*=/i,
  /drop\s+table|union\s+select/i,
  /__proto__|constructor\.prototype/i,
]

// Topics are no longer a boundary (#499, ADR-0069): the owl advises on the user's own tax matters
// with looked-up knowledge. What stays out is the promise of a binding legal opinion.
const STBERG_OUT_OF_SCOPE_PATTERNS = [/\b(verbindliche\s+rechtsauskunft|rechtsverbindliche\s+beratung)\b/i]

/**
 * The free first filter before any model runs. What is off topic is decided by the topic guard
 * (ADR-0069 §Themengrenze); these patterns stay only for obvious attacks, as the safety net for when
 * the guard is down and lets the turn through.
 */
export function checkAdvisorInputBoundary(message: string, digest: CaseDigest): {
  readonly replyText: string
  readonly meta: AdvisorMessageMeta
} | null {
  if (PROMPT_INJECTION_PATTERNS.some((rx) => rx.test(message))) {
    return topicRefusal('de', digest)
  }

  if (STBERG_OUT_OF_SCOPE_PATTERNS.some((rx) => rx.test(message))) {
    return {
      replyText:
        'Eine verbindliche Rechtsauskunft im Sinne des Steuerberatungsgesetzes oder eine Vertretung beim Finanzamt kann ich nicht übernehmen. Ich erkläre dir aber die Rechtslage genau, rechne mit dir durch, was sie für deine Erklärung bedeutet, und bereite mit dir vor, was du dem Finanzamt schreibst.',
      meta: {
        choices: ['Kanzlei-Endprüfung starten', 'Homeoffice-Pauschale prüfen', 'Spenden aus dem Vorjahr prüfen'],
      },
    }
  }

  return reviewAdvisorQuestion(message, digest)
}

/**
 * Words that put a sentence about someone other than the user: the spouse, a partner, a child.
 * "Frau Müller" or "Partnerschaft" do not count; "meine Frau" and "Partner" do.
 */
const OTHER_PERSON_PATTERN =
  /\b(?:(?:meine?|unsere?)\s+(?:frau|mann)\b|ehe(?:frau|mann|partner(?:in)?|gatt(?:e|in))\b|gatt(?:e|in)\b|partner(?:in)?\b|lebensgefährt(?:e|in)\b|kind(?:er)?\b|tochter\b|sohn\b|person\s+b\b)/i

/** Whether a message talks about the spouse, a partner or a child rather than the user alone. */
export function mentionsOtherPerson(message: string): boolean {
  return OTHER_PERSON_PATTERN.test(message)
}
