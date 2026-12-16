import type { Cents } from '@steuereule/core'
import type { McpDeps, McpSession } from '../mcp-session.js'
import { taxYearArg } from '../tool-args.js'
import { json, refused } from '../tool-results.js'

// Report amounts are already in cents. Years, selections and deferred values stay text.
const reportedValue = (value: string | Cents) => typeof value === 'number' ? { cent: value } : value

/**
 * The reports retrieved from the tax office (ADR-0121 rule 15): read only. Requesting the authorisation, entering
 * the code and retrieving stay with the person in the app. The sender is a third party and stays out, as in every
 * read tool (ADR-0052 amendment 3).
 */
export function registerPrefillTools(session: McpSession, deps: McpDeps): void {
  const { prefill } = deps
  if (!prefill) return
  const { server, userId } = session

  server.tool(
    'meldungen_vom_finanzamt',
    'Liest die Meldungen, die der Nutzer in der App vom Finanzamt abgerufen hat (Lohnsteuerbescheinigung, Rentenbezugsmitteilung, Kranken- und Pflegeversicherung, Riester, Basisrente), je Meldung mit den Feldern, die sie füllt, und die bestätigten Werte, die davon abweichen. Abrufen oder einrichten kann nur der Nutzer selbst in der App.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {
      if (!prefill.available) return refused('NOT_AVAILABLE: Der Abruf vom Finanzamt ist auf diesem Server nicht eingerichtet.')
      const { reports, plan, deviations } = await prefill.yearReports(userId, taxYear)
      return json({
        steuerjahr: taxYear,
        meldungen: reports.map((report) => ({
          id: report.id,
          art: report.kind,
          gemeldetAm: report.reportedOn,
          version: report.version,
          felder: plan.values.filter((v) => v.reportId === report.id).map(v => ({
            key: v.key,
            wert: reportedValue(v.reportedCent ?? v.value),
            ...(v.reportedCent === undefined ? {} : { vorschlag: reportedValue(v.value) }),
          })),
          nichtUebernommen: plan.notTakenOver.find((n) => n.reportId === report.id)?.reason ?? null,
        })),
        abweichungen: deviations.map((d) => ({ key: d.key, gemeldet: reportedValue(d.reported), eingetragen: reportedValue(d.entered) })),
      })
    },
  )
}
