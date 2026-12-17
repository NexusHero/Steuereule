import { bookingRequest, type AdvisorMessageMeta } from '@steuereule/core'

/** Prefer the tools and draft targets of this answer. Before there is a
 * draft, only specific household or task references can offer a local action.
 * An offer never makes a selection or changes the tax return. */
export function chatGuidance(message: string, meta?: AdvisorMessageMeta | null, taxYear?: number) {
  const actions = [...(meta?.actions ?? []), ...(meta?.action ? [meta.action] : [])]
  const targets = [...actions, ...(meta?.notStaged ?? [])]
  const household = targets.some(a => a.screen === 'kopplung') ||
    actions.some(a => a.person === 'B' || (a.field === 'familienstand' && a.newValue === 'Verheiratet')) ||
    meta?.printoutGapsAsked?.some(key => /^(?:personB|ehegatte|kopplung\.filingType)$/.test(key)) ||
    /\b(?:verheiratet|meine? (?:ehe)?(?:frau|mann|partnerin|partner)|person b|zusammenveranlagung|gemeinsam(?:e (?:steuer)?erklärung| veranlagt)|zusammen veranlagt|wir beide|married|my (?:wife|husband|spouse|partner)|joint (?:return|filing)|filing jointly)\b/i.test(message)
  const booking = taxYear === undefined ? null : bookingRequest(message, taxYear)
  const hasBusinessContext = targets.some(a => a.screen === 'buchung') ||
    meta?.thoughtSteps?.some(step => step.tool === 'stage_booking_draft') ||
    /\b(?:selbst(?:st)?(?:ä|ae)ndig|freiberuf|gewerbe|kleinunternehm|buchhaltung|betriebseinnahmen|eür\b|self[- ]employ|freelanc|sole propriet|bookkeeping|business income)/i.test(message)
  const business = booking === null ? hasBusinessContext : booking === 'current'
  const documents = /\b(?:abschlussbericht|belegabgleich|document report|receipt report)\b/i.test(message) ||
    (/(?:belege|dokumente|dateien|receipts|documents|files)/i.test(message) &&
     /(?:prüf|abgleich|abgeglichen|vergleich|gleiche|vollständig|verarbeitet|review|verify|check|reconcile|complete|processed)/i.test(message))
  return { household, business, documents }
}

/** A general question about joint filing can go straight to the owl. */
export function hasHouseholdFacts(text: string) {
  return chatGuidance(text).household && /\b(?:person [ab]|lohn|brutto|einkommen|verdient|gehalt|salary|income|earnings|steuererklärung|ausfüllen|übernimm|eintragen|erfasse|erstelle|joint return|eur|chf|euro|franken)\b|\d\s*€/i.test(text)
}
