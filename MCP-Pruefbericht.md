# SteuerEule im MCP-Praxistest

## Ergebnis der Umsetzung auf codex/mcp-improvements

Der Server bietet jetzt 54 Tools. Die folgenden Änderungen wurden lokal geprüft.

- Der Arbeitnehmerfall ohne Kinder und ohne Auslandsarbeit endet in beiden Interviewauskünften mit null offenen Fragen. Die Prüfung verweist für die Konfession auf den Nutzer und nennt dem Assistenten das Feld für die Kirchensteuerpflicht.
- `belege_auflisten` behält `felder` für bestehende Clients. `zuordnungen` enthält zusätzlich die Datensatz-ID, den Bezug zu einem Wert oder Vorschlag und bei einem mitverwalteten Partner die Kennzeichnung B.
- `betriebe_auflisten` nennt vorhandene Betriebe ohne Firmennamen. Bei mehreren Zielen verlangt `buchung_entwerfen` die Angaben `person` und `betrieb`. Der Nutzer sieht das Ziel in der App. Im Test wurde der Entwurf für A/2 erst nach Bestätigung gebucht. A/1 blieb leer.
- `beleg_auslesen` nimmt `taxYear` und `rawText` mit bis zu 32.000 Zeichen entgegen. Die Texterkennung aus dem PDF oder Foto bleibt wie in der App beim Client. Die Dokumentenparser liefern Vorschläge und melden abweichende Belegjahre. Sie speichern keine Werte. Für den Herkunftsnachweis die Datei separat hochladen und beim Eintragen ihre `receiptId` angeben.

Geprüft mit 233 API-Tests, 54 Core-Tests, 38 App-Tests sowie drei Durchläufen gegen die lokale API mit PostgreSQL. Davon sind zwei Akzeptanztests im Repository enthalten. Der dritte war ein zusätzlicher lokaler Durchlauf mit zwei Mietobjekten, zwei Belegen und zwei Betrieben. Die Typprüfungen der API und von Mobile Web waren erfolgreich. Die Belegauswertung wurde mit einer Lohnsteuerbescheinigung und einer Monitorrechnung geprüft. Weitere Dokumentarten wurden nicht einzeln über MCP getestet.

## Ursprünglicher Befund vor der Umsetzung

Stand a51f138a · 13.12.2026 · lokaler Worktree codex/mcp-qa

Der Arbeitnehmerfall kam über MCP bis zur Nutzerbestätigung. Für die automatische Gesprächsführung fehlt ein eindeutiges Signal, wann alle relevanten Fragen beantwortet sind.

## Aufbau und Reichweite

Separater Client des MCP TypeScript SDK über Streamable HTTP an /mcp, echter lokaler API-Prozess, isoliertes PostgreSQL mit Keystore, synthetisches Konto mit Testfreigabe. 52 Tools über tools/list. 63 interaktive Aufrufe von 24 verschiedenen Tools. Keine Anmeldung über den OAuth-Dialog eines Drittclients, keine externen Zahlungen oder Übermittlungen. Finanzamt-Abruf lokal nicht eingerichtet. Verbindung und Testdatenbank anschließend beendet.

Zusätzlich bestanden 185 bestehende Tests und der SSE-Akzeptanztest REQ-033. Ein separater SDK-Durchlauf lieferte 244 von 246 Katalogfeldern in 13 Masken über maske_felder. Konfession und Einladungscode fehlen bewusst. Buchungen nutzen eigene Tools. Die Zahl misst Auffindbarkeit, keine vollständige Schreibprüfung oder Abdeckung der App.

## Beobachtungen mit Testdaten

- Aus leerem Konto über Interview und Lohnsteuerbescheinigung einen Entwurf für 2025 erstellt. Brutto 65.000 Euro, Lohnsteuer 12.000 Euro. Eine ungültige Test-ID wurde im Stapel abgelehnt, die übrigen Werte gespeichert. Nach Korrektur blieben keine fehlenden Pflichtfelder.
- Lohnsteuer probeweise um 1.000 Euro erhöht. Die Simulation ergab 1.000 Euro Differenz, beim Lesen standen unverändert 12.000 Euro im Feld.
- Über feld_finden Homeoffice und Arbeitsmittel gesucht. Bei 150 Tagen und 900 Euro zeigte die Simulation 204 Euro mehr Erstattung. Nach dem Speichern verschob sich die App-Schätzung von 854–952 auf 1.058–1.156 Euro. Das prüft die Konsistenz der Anwendung, nicht die steuerliche Richtigkeit.
- 29 Einträge im Hauptvordruck und 11 in Anlage N warteten auf Bestätigung. Aufgabe angelegt und im Status offen wiedergefunden. Die Druckvorprüfung nannte beide Bestätigungen als letzte Hindernisse.
- 2024 separat Kind und Mietobjekt angelegt, je einen Betrag geschrieben, gelesen und beide eigenen Datensätze entfernt. Beide Listen waren danach leer.

## Prioritäten

1. **Interview einheitlich abschließen.** Im Fall 2025 job Angestellt, ausland Nein, kinder Nein, familienstand Ledig und die übrigen relevanten Fragen beantwortet. steuerbericht.interview.openQuestions war 0, pruefen.fragen leer, offene_fragen.openQuestions zweimal 4. Als Nächstes kam ch-wohnsitz, dazu ae-weitere-person. Der Bericht verwendet den Interviewstand, offene_fragen summiert einzelne Bereiche (apps/api/src/mcp/mcp-report.service.ts, Zeilen 112 und 132–144). Dieselbe Relevanzprüfung für beide verwenden. Optionale Bereiche separat kennzeichnen.
2. **Belege eindeutig zuordnen.** Im separaten HTTP-Durchlauf zwei Mietobjekte, zwei PDFs, je ein Eintrag mit eigener receiptId und instance, 9.600 und 12.000 Euro. Die Werte waren einzeln korrekt lesbar. belege_auflisten lieferte für beide nur vermietung.mieteinnahmen. maske_lesen nannte als Herkunft nur „du“. Zusätzlich zu felder strukturierte Verweise mit instance zurückgeben (apps/api/src/mcp/tools/read-tools.ts, Zeilen 120–125).
3. **Zuständigkeit präzisieren.** Bei leerem Fall nennt pruefen für religion den Bearbeiter „du“. maske_eintragen verweigert das Feld mit USER_ONLY. Stattdessen direkt kirchensteuerpflichtig anbieten und für die Konfession auf die App verweisen.
4. **Betriebswahl sichtbar machen.** Laut Code prüft buchung_entwerfen gegen den ersten Betrieb von Person A. Den Geltungsbereich in der Beschreibung nennen und bei Mehrbetriebsfällen eine Auswahl vorsehen. Keine erfolgreiche Buchung im Praxistest geprüft.

Bestätigen, Bezahlen und Einwilligungen bleiben beim Nutzer. Der Upload bietet keinen Aufruf des App-Scans. Das sind Produktgrenzen. Eine Abgabe per MCP ist im Toolangebot nicht vorhanden.

## Interaktive Aufrufe

| Tool | Anzahl |
|---|---:|
| steuerjahre_auflisten | 3 |
| haushalt_ueberblick | 2 |
| offene_fragen | 8 |
| maske_felder | 2 |
| maske_eintragen_stapel | 11 |
| steuerbericht | 4 |
| pruefen | 5 |
| maske_eintragen | 3 |
| auswirkung_simulieren | 1 |
| maske_lesen | 5 |
| ausdruck_vorpruefung | 3 |
| aufgabe_fuer_nutzer | 1 |
| aufgaben_auflisten | 1 |
| feld_finden | 2 |
| schaetzung_aufschluesseln | 1 |
| szenario_simulieren | 1 |
| kind_anlegen | 1 |
| vermietung_anlegen | 1 |
| kinder_auflisten | 2 |
| vermietungen_auflisten | 2 |
| meldungen_vom_finanzamt | 1 |
| buchungsentwuerfe_auflisten | 1 |
| kind_entfernen | 1 |
| vermietung_entfernen | 1 |
