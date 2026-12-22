import { fieldText } from '../../common/screen-access.js'
import { reportAmounts } from '../money.js'
import { maritalStatusFor } from '../../master-data/household.js'
import { z } from 'zod'
import { receiptReview, taxWire, decomposeProvenanceKey, fieldsOfScreen, PERSON_B_INTERVIEW_FIELDS, PERSON_B_SCREENS, provenanceKey, type FieldSpec, type Provenance, type Screen } from '@steuereule/core'
import { OWN_TOOL_SCREENS } from '../../ki/advisor-safety.js'
import { isOwnProvenance, type AssistantSessionInfo, type McpDeps, type McpSession } from '../mcp-session.js'
import { instanceArg, personArg, screenArg, taxYearArg } from '../tool-args.js'
import { json, refused } from '../tool-results.js'
import { ageAtYearEnd, churchTaxLiableFrom, readView, stateOfPostalCode } from '../read-view.js'

/** Where a value came from, as a kind; another assistant's name stays out (ADR-0052 amendment 3). */
function sourceOf(provenance: Provenance | undefined, assistant: AssistantSessionInfo): string {
  if (provenance === undefined || provenance.kind === 'nutzer') return 'nutzer'
  if (provenance.kind === 'assistent') return isOwnProvenance(provenance, assistant) ? 'du' : 'anderer-assistent'
  if (provenance.kind === 'finanzamt') return 'finanzamt'
  return provenance.kind === 'uebernahme' ? 'jahresuebernahme' : 'beleg'
}

/**
 * Reading back what is in the return (ADR-0052 amendment 3): amounts in plain, people only derived
 * (age, Bundesland, liable to church tax or not), third parties and free text only as "set".
 */
export function registerReadTools(session: McpSession, deps: McpDeps): void {
  const { server, userId, assistant } = session

  /** Whose record is read: Person B only where the user records her figures, and only her own masks. */
  async function readerFor(taxYear: number, screen: Screen, person: 'A' | 'B' | undefined): Promise<{ ok: true; dataUserId: string; specs: readonly FieldSpec[] } | { ok: false; error: string }> {
    const specs = fieldsOfScreen(screen)
    if (person !== 'B') return { ok: true, dataUserId: userId, specs }
    const spouse = await deps.link?.spouseForAdvisor(userId, taxYear)
    if (!spouse) return { ok: false, error: 'NO_PERSON_B: Es gibt für dieses Steuerjahr keine Zusammenveranlagung mit Person B.' }
    if (!spouse.recordable) return { ok: false, error: 'PERSON_B_OWNS_DATA: Person B pflegt ihre Angaben im eigenen Konto.' }
    if (screen === 'interview') return { ok: true, dataUserId: spouse.spouseUserId, specs: specs.filter((spec) => PERSON_B_INTERVIEW_FIELDS.has(spec.field)) }
    if (!PERSON_B_SCREENS.has(screen)) return { ok: false, error: 'JOINT_SCREEN: Diese Maske gehört zur gemeinsamen Erklärung; ohne `person` lesen.' }
    return { ok: true, dataUserId: spouse.spouseUserId, specs }
  }

  server.tool(
    'maske_lesen',
    'Liest die eingetragenen Werte einer Maske zurück, je Feld mit Stand (bestaetigt, unbestaetigt, vorschlag-offen, leer) und Herkunft (nutzer, du, anderer-assistent, jahresuebernahme, beleg, finanzamt). Beträge und Auswahlwerte im Klartext; Persönliches nur abgeleitet (Alter, Bundesland, kirchensteuerpflichtig) oder als „gesetzt“. Nutze es, um eigene Einträge zu prüfen, bevor du den Nutzer bestätigen lässt.',
    {
      taxYear: taxYearArg(),
      screen: screenArg(),
      instance: instanceArg('Datensatz-ID bei Masken mit mehreren Datensätzen (Kind: kinder_auflisten, Vermietung: vermietungen_auflisten)').optional(),
      person: personArg('B für die Angaben von Ehegatte oder Ehegattin, die der Nutzer führt; sonst A').optional(),
      nurGefuellte: z.boolean().optional().describe('true: leere Felder weglassen'),
    },
    async ({ taxYear, screen, instance, person, nurGefuellte }) => {
      if (OWN_TOOL_SCREENS.has(screen)) return refused('USE_BOOKING_TOOL: Buchungen liest du mit buchungsentwuerfe_auflisten (nur deine offenen Entwürfe); gebuchte Buchungen sind über diesen Zugang nicht lesbar.')
      const reader = await readerFor(taxYear, screen, person)
      if (!reader.ok) return refused(reader.error)
      if (reader.specs.some((spec) => spec.perInstance) && instance === undefined) return refused('RECORD_REQUIRED: Diese Maske braucht `instance` (z. B. aus kinder_auflisten).')

      const keys = reader.specs.map((spec) => provenanceKey(screen, spec.field, instance))
      const [values, markings] = await Promise.all([deps.confirmation.readMarkedValues(reader.dataUserId, taxYear, keys), deps.confirmation.list(reader.dataUserId, taxYear)])
      const felder = reader.specs.flatMap((spec, index) => {
        const key = keys[index]!
        const raw = values[key] ?? null
        const marking = markings.find((m) => m.key === key)
        const empty = raw === null || raw === ''
        if (empty && !marking?.proposal && nurGefuellte === true) return []
        const stand = marking?.proposal ? 'vorschlag-offen' : empty ? 'leer' : marking && !marking.confirmed ? 'unbestaetigt' : 'bestaetigt'
        return [
          {
            feld: spec.field,
            ...readView(spec, raw, taxYear),
            stand,
            ...(empty ? {} : { herkunft: sourceOf(marking?.provenance, assistant) }),
            ...(marking?.proposal ? { vorschlag: { ...readView(spec, marking.proposal.value, taxYear), herkunft: sourceOf(marking.proposal.provenance, assistant) } } : {}),
          },
        ]
      })
      return json({ screen, ...(person === 'B' ? { person: 'B' } : {}), ...(instance !== undefined ? { instance } : {}), felder })
    },
  )

  server.tool(
    'haushalt_ueberblick',
    'Der Haushalt auf einen Blick, ohne Namen und Kennungen: Veranlagung, je Person Alter am Jahresende, Bundesland, Familienstand, Berufsgruppe, Kirchensteuerpflicht und in welchem Land sie Lohn bezieht; Kinder als Nummer und Alter mit ihrer `instance`; Bearbeitungsstand. Nach steuerjahre_auflisten aufrufen, um den Fall einzuordnen.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {

      const person = async (dataUserId: string, label: 'A' | 'B') => {
        const v = await deps.confirmation.readMarkedValues(dataUserId, taxYear, ['stammdaten.geburtsdatum', 'stammdaten.plz', 'stammdaten.familienstand', 'stammdaten.religion', 'stammdaten.kirchensteuerpflichtig', 'interview.beruf', 'lstb.bruttoarbeitslohn', 'chLohnausweis.bruttolohn-total'])
        const liable = v['stammdaten.kirchensteuerpflichtig']
        return {
          person: label,
          alterJahre: ageAtYearEnd(fieldText(v['stammdaten.geburtsdatum'] ?? null), taxYear),
          bundesland: stateOfPostalCode(fieldText(v['stammdaten.plz'] ?? null)),
          familienstand: fieldText(v['stammdaten.familienstand'] ?? null),
          berufsgruppe: v['interview.beruf'] ?? null,
          // The user's confession wins over the yes/no the assistant may set (amendment 3, 7).
          kirchensteuerpflichtig: churchTaxLiableFrom(fieldText(v['stammdaten.religion'] ?? null)) ?? (liable === 'true' ? true : liable === 'false' ? false : null),
          lohnAus: [...(v['lstb.bruttoarbeitslohn'] != null ? ['Deutschland'] : []), ...(v['chLohnausweis.bruttolohn-total'] != null ? ['Schweiz'] : [])],
        }
      }
      const [summary, spouse, filing, kinder, marks] = await Promise.all([
        deps.cockpit.getSummary(userId, taxYear),
        deps.link?.spouseForAdvisor(userId, taxYear),
        deps.confirmation.readRawValues(userId, taxYear, ['kopplung.filingType', 'interview.familienstand']),
        deps.children?.list(userId, taxYear),
        deps.confirmation.list(userId, taxYear),
      ])
      const data = await person(userId, 'A')
      const confirmed = marks.some(mark => mark.key === 'interview.familienstand' && mark.confirmed)
      const own = { ...data, familienstand: maritalStatusFor(data.familienstand, filing['interview.familienstand'], confirmed) ?? null }
      const noChoice = filing['kopplung.filingType'] == null && !spouse
      const unknownStatus = noChoice && own.familienstand === null
      const undecided = noChoice && own.familienstand === 'verheiratet'
      return json({
        taxYear,
        status: summary ? reportAmounts(taxWire.cockpitStatus(summary.status)) : null,
        veranlagung: undecided || unknownStatus ? null : filing['kopplung.filingType'] ?? (spouse ? 'zusammen' : 'einzel'),
        ...(unknownStatus ? {
          veranlagungFestgelegt: false,
          naechsterSchritt: {
            hinweis: 'Frage zuerst nach dem Familienstand für dieses Steuerjahr. Trage nur die ausdrückliche Antwort ein und lies danach den Haushalt erneut. Eine unbestätigte Interviewangabe reicht nicht aus.',
            werkzeug: 'maske_eintragen', taxYear, screen: 'stammdaten', field: 'familienstand',
          },
        } : undecided ? {
          veranlagungFestgelegt: false,
          naechsterSchritt: {
            hinweis: 'Zuerst fragen, ob für dieses Steuerjahr Einzel- oder Zusammenveranlagung gewünscht ist. Nur die bestätigte Wahl eintragen. Danach den Haushalt erneut lesen.',
            werkzeug: 'maske_eintragen', taxYear, screen: 'kopplung', field: 'filingType', optionen: ['einzel', 'zusammen'],
          },
        } : { veranlagungFestgelegt: true }),
        personen: [
          own,
          ...(spouse ? [spouse.recordable ? { ...(await person(spouse.spouseUserId, 'B')), angaben: 'führt der Nutzer' } : { person: 'B', angaben: 'eigenes Konto, hier nicht lesbar' }] : []),
        ],
        kinder: (kinder?.kinder ?? []).map((k) => ({ instance: k.id, nummer: k.sequenceNumber, alterJahre: ageAtYearEnd(k.geburtsdatum, taxYear) })),
      })
    },
  )

  server.tool(
    'belege_auflisten',
    'Listet die Belege im Posteingang ohne Dateinamen: belegId, Art, Jahr, Belegdatum, ob eine Datei dazu gespeichert ist (`hatDatei`) und die verknüpften Felder. zuordnungen nennt je Wert oder Vorschlag die Maske, das Feld, bei Person B die Person und ggf. die Datensatz-ID (instance). Die belegId gibst du bei maske_eintragen als receiptId mit.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {
      const [receipts, markings, spouse] = await Promise.all([
        deps.receipts.list(userId), deps.confirmation.list(userId, taxYear), deps.link?.spouseForAdvisor(userId, taxYear),
      ])
      const links = new Map<string, { screen: Screen; field: string; instance: string | null; person?: 'B'; art: 'wert' | 'vorschlag' }[]>()
      const index = (marking: typeof markings[number], person?: 'B') => {
        const add = (source: Provenance | undefined, art: 'wert' | 'vorschlag') => {
          if (!source || !('receiptId' in source) || !source.receiptId) return
          const entries = links.get(source.receiptId) ?? []
          entries.push({ ...decomposeProvenanceKey(marking.key), ...(person ? { person } : {}), art })
          links.set(source.receiptId, entries)
        }
        add(marking.provenance, 'wert')
        add(marking.proposal?.provenance, 'vorschlag')
      }
      for (const marking of markings) index(marking)
      if (spouse?.recordable) {
        const partner = await deps.confirmation.list(spouse.spouseUserId, taxYear)
        for (const marking of partner) index(marking, 'B')
      }
      return json({
        restliste: receiptReview(taxYear, receipts.map(doc => {
          const confirmed = (links.get(doc.id) ?? []).filter(l => l.art==='wert' && !doc.filledFields.some(f =>
            f.taxYear===taxYear && f.screen===l.screen && f.field===l.field && f.person===(l.person ?? 'A') && f.instance===l.instance))
          return {...doc,filledFields:[...doc.filledFields,...confirmed.map(l => ({...l,taxYear,person:l.person ?? 'A',actionId:''}))]}
        })),
        belege: receipts
          .filter((r) => r.assignment.taxYear === undefined || r.assignment.taxYear === taxYear)
          .map((r) => {
            const zuordnungen = links.get(r.id) ?? []
            const felder = zuordnungen.filter((link) => link.art === 'wert' && !link.person).map((link) => `${link.screen}.${link.field}`)
            return { belegId: r.id, art: r.kind, steuerjahr: r.assignment.taxYear ?? null, belegdatum: r.belegdatum, hatDatei: r.hasFile, felder, zuordnungen }
          }),
      })
    },
  )
}
