import { reportAmounts } from '../money.js'
import type { McpDeps, McpSession } from '../mcp-session.js'
import { taxYearArg } from '../tool-args.js'
import { json } from '../tool-results.js'

/**
 * Comparisons from the case itself (#548): joint against separate assessment from the recorded figures of
 * both persons, this year beside the year before, the Verlauf's analyses of the Bescheid years (ADR-0126)
 * and the preview of the running year (ADR-0129).
 * Figures and names of masks and fields only.
 */
export function registerComparisonTools(session: McpSession, deps: McpDeps): void {
  const { server, userId } = session
  const report = deps.report

  const history = deps.historyAnalysis
  if (history) {
    server.tool(
      'verlauf_auswerten',
      'Liest die Auswertungen des Verlaufs für jedes Jahr mit Bescheid, dieselben Zahlen wie in der App (ADR-0126): was 1.000 € mehr brutto je Person netto bringen (`extraThousand`; `socialBasis: durchschnitt` = Sozialabgaben mit dem Durchschnittssatz, weil die Beitragsbemessungsgrenzen des Jahres fehlen, oberhalb einer Grenze ist es weniger; `provisionDeductionCent` = so viel vom Mehrbrutto bleibt steuerfrei, weil die höheren Beiträge als Vorsorgeaufwendungen abziehbar sind, `null` = nicht eingerechnet), was die Steuer gesenkt hat in der Reihenfolge des Gesetzes (`reductions`; `source: erklaerung` = steht nicht im Bescheid, wie erklärt; die Schritte sind eine Aufteilung in dieser Reihenfolge, ein früherer wirkt wegen der Progression stärker; `reductionsMissing: tarifWeichtAb` = der Tarif ergibt die festgesetzte Steuer nicht, etwa wegen Progressionsvorbehalt, deshalb keine Aufteilung), das Netto in Preisen von `referenceYear` (`realNet`), was der Wechselkurs gegenüber dem Vorjahreskurs netto bewirkt hat (`exchangeRate`), den Vorteil der Zusammenveranlagung (`splitting`) und die Ersparnis der eingetragenen Abzüge (ohne Vorsorge aus der Lohnbescheinigung) pro Stunde aktiver Zeit in der App (`perHour`). Jahre ohne Bescheid fehlen. Nur Zahlen, keine Namen.',
      {},
      async () => json(reportAmounts(await history.read(userId), 'verlauf')),
    )
  }

  const preview = deps.yearPreview
  if (preview) {
    server.tool(
      'vorschau_lesen',
      'Mit annahmenJahr stattdessen nur Vergleichsmodelle des angegebenen Jahres lesen. credit vergleicht geschätzte anrechenbare Quellensteuer mit der aufgerundeten Zeile 25 der Anlage N-Gre, allowance den steuerpflichtigen Lohn ohne Abzug der enthaltenen Zulage, payment den Saldo ohne erfasste Vorauszahlungen. before und after sind Salden in Cent, missing sperrt die Variante. Keine Rechtsaussage oder automatische Wahl. Ohne annahmenJahr liest das Werkzeug die Vorschau des laufenden Steuerjahres (`taxYear`), dieselben Zahlen wie in der App (ADR-0129): die Schätzung zum Stand `asOf`, wobei für Teile, die im laufenden Jahr noch leer sind, die Werte des Vorjahres `basedOnYear` einspringen (`standIns` nennt diese Teile, leer = das laufende Jahr steht für sich; nichts davon wird ins laufende Jahr geschrieben). `estimate.kind: spanne` trägt `result` (Erstattung oder Nachzahlung als Spanne `from` bis `to`, positiv = Erstattung), `incomeTax` und `taxableIncome`; `offen` nennt in `missing`, was fehlt, `nicht-moeglich` in `reason`, warum es keine Schätzung gibt. `levers` nennt, was bis `deadline` die Steuer noch senkt, jeweils als Spielraum und Beispiel, nie als Empfehlung: `altersvorsorge` (Höchstbetrag `capEur`, eingetragen `enteredEur`, frei `roomEur`, `extraEur` mehr spart `saving`), `haushalt` (§ 35a, je `services` und `craftsmen`: schon erreichte Ermäßigung `reductionEur`, noch frei `roomEur`, dafür nötige Arbeitskosten `spendForRoomEur`), `pauschale` (Werbungskosten `expensesEur` liegen `gapEur` unter dem Pauschbetrag `lumpSumEur`), `spende` (eine Spende von `exampleEur` spart `saving`). Ersparnisse ohne Soli und Kirchensteuer. Es ist eine Vorschau: nenne sie so und gib das Ergebnis als Spanne wieder. Nur Zahlen, keine Namen.',
      { annahmenJahr:taxYearArg().optional() },
      async ({annahmenJahr}) => {
        if (annahmenJahr !== undefined) return preview.assumptions
          ? json(reportAmounts(await preview.assumptions(userId,annahmenJahr),'vorschau')) : json({missing:'estimate'})
        return json(reportAmounts(await preview.read(userId),'vorschau'))
      },
    )
  }

  if (!report) return
  server.tool(
    'veranlagung_vergleichen',
    'Vergleicht Zusammen- und Einzelveranlagung aus den erfassten Zahlen beider Personen (Schätzung der App), ohne dass du ein Einkommen des Partners angibst: beide Steuerbeträge, die Differenz und ob das Ergebnis eindeutig ist, oder warum kein Vergleich möglich ist (z. B. keine Person B). Nicht verwechseln: veranlagungsarten_vergleichen rechnet mit frei angegebenen Einkommen, dieses Werkzeug mit den erfassten Daten des Nutzers.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {
      return json(reportAmounts(await report.compareFilingTypes(userId, taxYear)))
    },
  )

  server.tool(
    'vorjahr_vergleichen',
    'Legt die Aufschlüsselung der Schätzung (wie schaetzung_aufschluesseln) für dieses Jahr und das Vorjahr nebeneinander, mit der Veränderung der Hauptzahlen, und nennt die Felder, die im Vorjahr einen Wert hatten und jetzt leer sind (nur Masken und Feldnamen), sowie die Zahl der Kinder und Vermietungsobjekte in beiden Jahren. Frag den Nutzer, was davon dieses Jahr wieder zutrifft; übernimm keine Werte ungefragt.',
    { taxYear: taxYearArg() },
    async ({ taxYear }) => {
      const comparison = await report.compareYears(userId, taxYear)
      if (comparison.ok !== true) return json(comparison)
      // Records carry ids of their own year: counted, never matched or named.
      const count = async <T>(read: ((year: number) => Promise<readonly T[]>) | null) =>
        read === null ? undefined : { vorjahr: (await read(taxYear - 1)).length, diesesJahr: (await read(taxYear)).length }
      const { rentals, children } = deps
      const [vermietungsobjekte, kinder] = await Promise.all([
        count(rentals ? (year) => rentals.listForUserAndYear(userId, year) : null),
        count(children ? async (year) => (await children.list(userId, year)).kinder : null),
      ])
      return json({ ...reportAmounts(comparison) as object, datensaetze: { ...(vermietungsobjekte ? { vermietungsobjekte } : {}), ...(kinder ? { kinder } : {}) } })
    },
  )
}
