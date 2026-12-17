import { randomUUID } from 'node:crypto'
import { businessOfInstance, instanceForBusiness, checkBookingDraft, decomposeProvenanceKey, parseBookingDraft, provenanceKey, serializeBookingDraft, type BookingDraft } from '@steuereule/core'
import { z } from 'zod'
import { TOOL_ARG_SCHEMAS } from '../../ki/advisor-tools.js'
import { isOwnProvenance, provenanceOf, type McpDeps, type McpSession } from '../mcp-session.js'
import { taxYearArg } from '../tool-args.js'
import { json, refused } from '../tool-results.js'

/** How many drafts of one assistant may wait for the user at once in a year. */
export const MAX_OPEN_BOOKING_DRAFTS = 25

const BOOKING_FIELD = 'entry'

/** A draft as the assistant reads it back: the booking itself, in cents, without anything else of the book. */
function describeDraft(instance: string, draft: BookingDraft) {
  const { person, business } = businessOfInstance(instance)
  return {
    entwurf: instance,
    person,
    betrieb: business,
    datum: draft.date,
    belegnummer: draft.documentNumber,
    text: draft.text,
    summeCent: draft.lines.filter((line) => line.side === 'debit').reduce((sum, line) => sum + line.amount, 0),
    zeilen: draft.lines.map((line) => ({ konto: line.account, seite: line.side, betragCent: line.amount, ...(line.taxKey === undefined ? {} : { steuerschluessel: line.taxKey }) })),
    ...(draft.asset === undefined ? {} : { anlagegut: { bezeichnung: draft.asset.label, abschreibung: draft.asset.method } }),
  }
}

/**
 * Booking drafts for the self-employed (#549, ADR-0101 §18, ADR-0052 amendment 6): checked as the in-app
 * advisor checks them, filed as an open proposal on `buchung:<entwurf>.entry`, and posted only when the user
 * takes it on "Prüfen & bestätigen". An own open draft is taken back with eintrag_zuruecknehmen.
 */
export function registerBookingTools(session: McpSession, deps: McpDeps): void {
  const { server, userId, assistant } = session
  const business = deps.business
  if (!business) return
  const targets = async (taxYear: number) => {
    const spouse = await deps.link?.spouseForAdvisor(userId, taxYear)
    const own = await business.bookingTargets(userId, taxYear, 'A')
    return spouse?.recordable ? [...own, ...await business.bookingTargets(userId, taxYear, 'B')] : own
  }

  server.tool(
    'betriebe_auflisten',
    'Nennt die vorhandenen Betriebe für Buchungsentwürfe je Person mit Name, Nummer und Kontenrahmen. Der Name dient nur zur Anzeige. Person und Nummer bei buchung_entwerfen angeben.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => json({
      taxYear,
      betriebe: (await targets(taxYear)).map(({ person, business: businessNumber, name, chart, mode, smallBusiness, lockedThrough }) => ({
        person, betrieb: businessNumber, name, kontenrahmen: chart, gewinnermittlung: mode, kleinunternehmer: smallBusiness, festgeschriebenBis: lockedThrough,
      })),
    }),
  )

  const draftArgs = TOOL_ARG_SCHEMAS.stage_booking_draft.shape
  // The parameters an external model reads (MCP-18); the in-app advisor's schema carries no descriptions.
  const draftShape = {
    ...draftArgs,
    date: draftArgs.date.describe('Buchungsdatum YYYY-MM-DD, im Steuerjahr'),
    documentNumber: draftArgs.documentNumber.describe('Belegnummer der Buchung'),
    text: draftArgs.text.describe('Buchungstext, wie er im Buch steht'),
    lines: draftArgs.lines.describe('Die Buchungszeilen (2 bis 20): Konto, debit (Soll) oder credit (Haben), Betrag in ganzen Cent, optional taxKey und amountIs (gross/net)'),
    asset: draftArgs.asset.describe('Nur für ein Anlagegut: Bezeichnung und Abschreibungsart'),
    label: draftArgs.label.describe('Kurzer Titel des Entwurfs, den der Nutzer unter „Prüfen & bestätigen“ sieht'),
    reason: draftArgs.reason.describe('Warum du so buchst, in einem Satz (für dich; wird nicht gespeichert)'),
  }

  /** The open drafts this assistant filed in the year, oldest key first. */
  async function ownOpenDrafts(taxYear: number): Promise<{ instance: string; draft: BookingDraft }[]> {
    const markings = await deps.confirmation.list(userId, taxYear)
    return markings.flatMap((marking) => {
      if (!marking.key.startsWith('buchung:') || marking.proposal === null || typeof marking.proposal.value !== 'string') return []
      if (!isOwnProvenance(marking.proposal.provenance, assistant)) return []
      const parsed = parseBookingDraft(marking.proposal.value)
      const { instance } = decomposeProvenanceKey(marking.key)
      return parsed.ok && instance !== null ? [{ instance, draft: parsed.draft }] : []
    })
  }

  server.tool(
    'buchung_entwerfen',
    'Bereitet eine Buchung als Entwurf vor. Bei mehreren Betrieben zuerst betriebe_auflisten und das Ziel mit dem Nutzer klären. Gebucht wird nichts: Der Entwurf wartet in der App unter „Prüfen & bestätigen“, bis der Nutzer ihn übernimmt oder verwirft. Beträge in ganzen Cent, `side` debit (Soll) oder credit (Haben), Konten aus dem Kontenrahmen des Buchs, `taxKey` z. B. ust19, ust7, vst19, vst7, kleinunternehmer, none; Bruttobeträge teilt die App selbst auf. Für ein Anlagegut `asset` mit Abschreibung. Die App prüft Konten, Steuerschlüssel, Ausgleich von Soll und Haben und die Festschreibung und nennt sonst den Grund. Eigene offene Entwürfe: buchungsentwuerfe_auflisten; zurücknehmen mit eintrag_zuruecknehmen (Maske "buchung", Feld "entry", instance = entwurf).',
    {
      taxYear: taxYearArg(),
      person: z.enum(['A', 'B']).optional().describe('Person aus betriebe_auflisten'),
      betrieb: z.number().int().min(1).max(99).optional().describe('Betriebsnummer der Person aus betriebe_auflisten'),
      ...draftShape,
    },
    async ({ taxYear, person, betrieb, label, reason: _reason, ...raw }) => {
      const available = await targets(taxYear)
      if (!available.length) return refused('NO_BOOK: Für dieses Jahr ist kein Betrieb eingerichtet. Bitte den Nutzer, das in der App zu prüfen.')
      // Unqualified older clients only know A's first business. Never redirect a draft silently.
      if (available.length > 1 && (person === undefined || betrieb === undefined)) {
        return refused('BUSINESS_REQUIRED: Frage den Nutzer nach dem Ziel und gib person und betrieb aus betriebe_auflisten an.')
      }
      const target = available.find((b) => b.person === (person ?? 'A') && b.business === (betrieb ?? 1))
      if (!target) return refused('BUSINESS_UNKNOWN: Wähle Person und Betrieb aus betriebe_auflisten.')
      const parsed = parseBookingDraft(JSON.stringify(raw))
      if (!parsed.ok) return refused(`INVALID_BOOKING: ${parsed.reason}`)
      const check = checkBookingDraft(parsed.draft, target)
      if (!check.ok) return refused(`${check.code.toUpperCase()}: ${check.reason}`)
      // Count and file under one lock per assistant and year: calls in parallel stay under the cap (MCP-23).
      const filed = await deps.locks.withLock(`mcp-booking:${userId}:${taxYear}:${assistant.clientId}`, async () => {
        if ((await ownOpenDrafts(taxYear)).length >= MAX_OPEN_BOOKING_DRAFTS) return null
        // Each draft is its own booking: its reference is the instance the confirmation path posts it under.
        const instance = instanceForBusiness(target.business, `entwurf-${randomUUID().slice(0, 12)}`, target.person)
        await deps.confirmation.fileProposal(userId, taxYear, provenanceKey('buchung', BOOKING_FIELD, instance), serializeBookingDraft(parsed.draft), provenanceOf(assistant))
        return instance
      })
      if (filed === null) return refused(`TOO_MANY_DRAFTS: Es warten schon ${MAX_OPEN_BOOKING_DRAFTS} deiner Entwürfe auf den Nutzer. Er muss erst welche übernehmen oder verwerfen.`)
      const instance = filed
      return json({
        ok: true,
        ergebnis: 'vorschlag',
        entwurf: instance,
        titel: label,
        buchung: describeDraft(instance, parsed.draft),
        hinweis: 'Nichts ist gebucht. Der Nutzer übernimmt oder verwirft den Entwurf in der App unter „Prüfen & bestätigen“.',
      })
    },
  )

  server.tool(
    'buchungsentwuerfe_auflisten',
    'Listet deine Buchungsentwürfe des Steuerjahres, über die der Nutzer noch nicht entschieden hat (übernommene oder verworfene erscheinen nicht mehr).',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {
      const drafts = await ownOpenDrafts(taxYear)
      return json({ taxYear, entwuerfe: drafts.map(({ instance, draft }) => describeDraft(instance, draft)) })
    },
  )
}
