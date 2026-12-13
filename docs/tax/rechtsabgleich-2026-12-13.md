# SteuerEule – Rechtsabgleich von Rechenkern und Beratung

13.12.2026 · Deutschland · Prüfstand 37053fa4 · Veranlagungsjahre 2022–2026 mit Schwerpunkt 2025/26 · Schweiz im Arbeitnehmerfall

## Umsetzung im Fach-PR

Die nummerierten Befunde unten dokumentieren den Ausgangszustand. Der Fach-Branch baut auf `e6f774b1` auf. Die [ursprünglichen Ergebnisse](rechtsabgleich-2026-12-13.txt) bleiben erhalten. Die [neue Ausgabe](rechtsabgleich-2026-12-13-nachher.txt) gehört zum aktualisierten Prüfprogramm. Alle Zahlen stammen aus synthetischen Fällen. [UX-PR #707](https://github.com/NexusHero/Steuereule/pull/707) bleibt separat.

| Bereich | Geprüftes Verhalten | Grenze |
|---|---|---|
| 01, 03, 04 | Gründung mit 30.000 € Umsatz liefert in Werkzeug und Kern dasselbe Ergebnis. Bei 50.000 € Gesamtbetrag und 16.000 € Spenden sinkt die geschätzte Erstattung von 3.532 auf 1.680 €. Bei 24.000 € Rente und 4.000 € festem Freibetrag werden 20.000 € angesetzt. | Geschäftliche Vergleichsbasis muss vorliegen. Spendenvortrag, Sonderfälle und außerordentliche Rentenanpassungen brauchen eigene Angaben. |
| 02 | Bei 200 vereinbarten Tagen scheitern 39 Rückfahrten an der Quote. 40 genügen bei 36 zulässigen und 36 tatsächlichen Nichtrückkehrtagen. 37 überschreiten die Grenze. Fehlende Angaben ab 2026 lassen die Entscheidung offen. | Die individuelle Grenze wird erfasst. Der Kalender und die Aufteilung nach Tätigkeitsstaat bei Wegfall sind nicht automatisiert. |
| 05, 06 | Keine fiktive Spenden- oder Mietwirkung bei fehlender Zulagenprüfung bzw. Dauer. | Vollständige Günstigerprüfung und monatsweise Kostenaufteilung bleiben offen. |
| 07, 09, 12 | Kinderrang und Bonus 2022, Centgrenze für Erhaltungsaufwand und jahresbezogene Anlage N für 2022–2025. Kennzahl 140 erhält Lohnsteuer und 335 reguläre Tage. | Volljährige Kinder und unterjährig endende Betreuung erfordern Nachweise. Keine automatische Sonderfallzuordnung zu 336. Die Quelle für Lohnsteuer liefert volle Euro. |
| 08, 10, 11 | Bei 4.968 € Gewerbesteuer und 1.000 € anteiliger Einkommensteuer bleiben 3.968 €. Ohne die anteilige Einkommensteuer bleibt der Nettobetrag offen. Alltagsgegenstand und zur Einkunftserzielung genutztes sonstiges Wirtschaftsgut haben eigene Fälle. Beim Erbfall mit 100.000 € Kapitalwert ergibt der Test 94.000 € steuerpflichtigen Erwerb. | Der Nutzer muss die Einordnung und die Werte belegen. Ohne Kapitalwert und tatsächlich geschuldete Steuer auf frühere Erwerbe rechnet das Werkzeug beispielhaft mit null. Es ermittelt keine Bewertung oder Erwerbshistorie. |
| 13–18 | Prüfbeispiele und Rechtsquellen unten. | Ein bestandener Tarifvergleich bestätigt nur den Tarif. |

### Nachweis für Entwürfe, Belege und Beratung

- Der Server verwirft widersprüchliche Sammeländerungen vor dem Schreiben. Eine gegenteilige Hauptantwort setzt abhängige offene Vorschläge außer Kraft. Bereits bestätigte Änderungen und semantisch verwandte Freitexte werden nicht automatisch umgeschrieben.
- Die gemeinsame Vorschau nutzt eine Transaktion mit Rücknahme. Der Integrationstest vergleicht Feldwerte und Gesamtschätzung vor und nach dem Versuch. Bei offenen Alternativen, neuen Datensätzen oder ungeeigneten Simulationen bleibt die Wirkung offen.
- Bei Belegen werden Zuordnung, Entwurfsjahr und Beleg-ID zusammen geprüft. Unsichere Werte bleiben bei Personenwechsel zur Prüfung offen. Manuelle Korrekturen bleiben erhalten. Eine durchgängige Rückverfolgung jeder PDF-Zelle bis zur markierten Originalstelle ist weiterhin offen.
- Die Oberfläche kennzeichnet prüfbedürftige Werte und offene Wirkungen. Sechs zusätzliche Live-Prüffälle in `apps/api/test/eval/advisor-knowledge.eval.test.ts` verlangen Rückfragen, Grenzbeträge oder Nachweise. Es liegt keine neue Live-Messung vor. Die folgenden Tests sind keine Qualitätsquote für Modellantworten und keine steuerliche Freigabe.
- Gegen eine frisch migrierte lokale Datenbank bestanden 30 Tests in den Gruppen `advisor-effect-preview.integration`, `req-021-ch-items-fold`, `req-024` und `person-b-cross-border`. Kein neuer vollständiger Browserlauf und keine Abgabe.

## Entscheidung

Der Einkommensteuertarif besteht die Vergleichsrechnung. Für eine verbindlich klingende Einzelfallauskunft fehlen in mehreren Bereichen entscheidende Tatsachen. Vor einer Freigabe sollten Eule, MCP und Vorschau dieselben Fallangaben verarbeiten und bei fehlenden Angaben eine offene Frage ausgeben. Die folgenden Prioritäten beziehen sich auf das Risiko falscher Entscheidungen.

- **P0** – Auskunft kann im geprüften Fall kippen oder die Erstattung wesentlich verzerren. Betroffene Empfehlung bis zur Klärung zurückhalten.
- **P1** – Fehler in einem Grenzfall, unvollständiges Modell oder irreführende Anzeige. Vor breiter Nutzung korrigieren.
- **P2** – Abgesicherte Rechenregel mit zusätzlichem Prüfbedarf im Dialog.

[Prüfprogramm](rechtsabgleich-2026-12-13.mjs) und [Originalausgabe](rechtsabgleich-2026-12-13.txt) enthalten ausschließlich synthetische Fälle. Nach Installation der Workspace-Abhängigkeiten im Repo-Stamm ausführen.

```sh
pnpm --filter @steuereule/api run skills:generate
node --import ./apps/api/node_modules/tsx/dist/esm/index.mjs docs/tax/rechtsabgleich-2026-12-13.mjs
```

Der Tarifvergleich zählt Abweichungen. Die weiteren Beispiele protokollieren Istwerte, deren rechtliche Bewertung unten steht. Ein Exitcode 0 allein ist keine fachliche Freigabe. Geprüft wurden Funktionen, Eingabeschemata, ausgewählte Aufrufwege, Systemanweisungen und Fachtexte. Keine Live-LLM-Stichprobe, kein ELSTER-Abgleich und keine Prüfung aller Sonderfälle, DBA, Übergangsvorschriften oder anhängigen Verfahren. Eine isolierte Funktion kann bereits vorgefilterte Eingaben erwarten. Solche Befunde sind gesondert bezeichnet. Gesetz und Abkommen bestimmen den Maßstab, BMF-Schreiben zeigen die Verwaltungspraxis, Entscheidungen sind nach Streitjahr und Sachverhalt eingeordnet.

## Sechs Fälle mit höchster Priorität

| Fall | Risiko | Nächste Frage der Eule |
|---|---|---|
| 01 · Gründung | 100.000 € statt 25.000 € Umsatzgrenze | Wann hast du die Tätigkeit aufgenommen? |
| 02 · Schweiz | Unzutreffender Grenzgängerstatus | An wie vielen der vereinbarten Arbeitstage bist du tatsächlich hin- und zurückgefahren? |
| 03 · Spenden | 1.852 € zu hohe Erstattung im Beispiel | Gibt es einen festgestellten Spendenvortrag? |
| 04 · Rente | 800 € zu wenig steuerpflichtige Rente im Beispiel | Welcher Rentenfreibetrag steht im letzten Bescheid? |
| 05 · Riester | 320 € scheinbarer Zusatzvorteil oberhalb des Höchstbetrags | Welche Zulagen stehen dir für dieses Jahr zu? |
| 06 · Zweitwohnung | Monatsmiete fließt nur einmal ein | Für welche Monate hast du die Wohnung gemietet? |

Die Fragen sind Beispiele für noch fehlende Angaben. Bereits belegte Fakten sollen direkt übernommen werden.

### 01 · P0 · Bei einer Gründung entscheidet der Zugangsweg über die Umsatzsteuer

**Reproduziert** in `packages/core/src/domains/business-taxes.ts:43–75` und mit dem echten Schema aus `apps/api/src/ki/advisor-tools.ts:285–289`. Die Weitergabe betrifft `ki/tools/deterministic-checks.ts:10–15` und `mcp/mcp-advice-tools.ts:163–166` unter `apps/api/src`.

2025, vier Monate seit Gründung, 0 € im Vorjahr, 30.000 € relevanter Gesamtumsatz. Der Kern setzt 25.000 € an und erkennt die Überschreitung. Nach der Schema-Validierung fehlt die Gründung. Der gleiche Kern meldet nun 100.000 € und „zulässig“. Auch die Tätigkeitsdauer im Vorjahr geht verloren. Der Test durchläuft Schema und Kern, keinen Netzwerkaufruf.

[§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html) und [BMF vom 18.03.2025, Abschn. 19.1 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3#page=11) unterscheiden im Inland ab 2025 das Gründungsjahr mit tatsächlichem Umsatz bis 25.000 € vom laufenden Betrieb mit höchstens 25.000 € im Vorjahr und 100.000 € im laufenden Jahr. Der überschreitende Umsatz ist bereits steuerpflichtig. Der Kern trifft 25.000/25.001 € und bei laufendem Betrieb die erste Überschreitung am 05.07.2025 nach exakt 100.000 €.

**Abnahme** – Gründungsdatum, Verzicht, maßgebliche Umsatzarten und Umsatzfolge abfragen. „Vorjahr null“ ist kein Beleg für eine Gründung. Dieselben Daten durch UI, Chat und MCP bis zum Ergebnis testen. Bei Überschreitung den betroffenen Umsatz und die Folgerechnungen erklären. Einen Verzicht erst nach Vergleich von Vorsteuer, Kundenstruktur und Bindungsdauer empfehlen.

### 02 · P0 · Schweiz – die 60-Tage-Frage genügt nicht

`packages/core/src/domains/cross-border.ts:9–18`, `cross-border-plausibility.ts:34,59`, `apps/api/src/ch-salary-certificate/salary-certificate-data.ts:43`, `apps/api/src/printout/printout.service.ts:68`. Mit deutschem Wohnsitz liefern 36, 37 und 60 Nichtrückkehrtage jeweils „echter Grenzgänger“, 61 verneint den Status. Für eine ansonsten qualifizierte Vollzeitstelle über das ganze Jahr passt die Grenze. Die Funktion kann Jahr, Arbeitsrhythmus und tatsächliche Rückkehrquote nicht unterscheiden.

[Art. 15a DBA Deutschland–Schweiz und Protokoll](https://www.bundesfinanzministerium.de/Content/DE/Standardartikel/Themen/Steuern/Internationales_Steuerrecht/Staatenbezogene_Informationen/Laender_A_Z/Schweiz/2026-07-15-Schweiz-DBA-Bekanntmachung-Neufassung.pdf?__blob=publicationFile#page=16), [Inkrafttreten am 27.11.2025](https://www.bundesfinanzministerium.de/Content/DE/Standardartikel/Themen/Steuern/Internationales_Steuerrecht/Staatenbezogene_Informationen/Laender_A_Z/Schweiz/2025-12-23-Schweiz-DBA-Bekanntmachung-Protokoll.pdf?__blob=publicationFile&v=3#page=1) und [Art. 23 zur Anwendung](https://dserver.bundestag.de/brd/2025/0389-25.pdf#page=18) verlangen ab 2026 für die regelmäßige Rückkehr an mindestens 20 % der vereinbarten Arbeitstage die Fahrt zum Arbeitsort und zurück. Bei 200 vereinbarten Tagen sind 39 solcher Tage zu wenig. 40 erfüllen dieses einzelne Merkmal. Bei ganzjährig drei statt fünf Arbeitstagen pro Woche sind regelmäßig 36 schädliche Tage die Grenze, 37 zu viele. Kürzere tägliche Stunden bei unverändert fünf Tagen sind anders zu behandeln. Unterjährige Beschäftigung gesondert rechnen.

**Rechtsprechung** – [BFH VI B 3/25, 19.09.2025](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202520279/) zur Krankheit und [BFH VI R 31/24, 09.04.2026](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202610131/) zur beruflich bedingten Unzumutbarkeit betreffen die frühere Abkommenslage. Keine pauschale Kürzung wegen Krankheit oder Entscheidung nur nach Kilometern daraus ableiten. [BFH I R 32/19, 01.06.2022](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202210216/) bei mehrtägigen Diensten berücksichtigen.

**Abnahme** – Zuerst Jahr, Ansässigkeit, Beschäftigungszeitraum, Wochenmodell, vertragliche Tage und tatsächliche Hin- und Rückfahrten erheben. Dann berufliche Gründe, Schichten, Übernachtungen und Nachweise klären. Bis dahin Status offen lassen. Die Eule soll fehlende Tage aus Kalender und Arbeitgeberbescheinigung gezielt zur Bestätigung anbieten. Diese Daten fehlen auch im Fachtext `grenzgaenger-ausland.md:9–19` teilweise.

### 03 · P0 · Spenden erhöhen die Erstattung über die Höchstgrenze hinaus

`packages/core/src/domains/employee.ts:27`, `engine/tax-estimate.ts:485`, `engine/married-estimate.ts:243` und `apps/api/src/tax-estimate/tax-estimate.service.ts:233,478`. Der Pfad fasst verschiedene Sonderausgaben zusammen. Die reine Spendenkomponente braucht vor der Zusammenführung eine eigene Grenze.

**Reproduziert** für 2025, ledig, 51.230 € Arbeitslohn, 1.230 € Pauschbetrag, 9.000 € Lohnsteuer und zur Isolation Sozialversicherung null. Bei gewöhnlichen begünstigten Spenden von 10.000 € zeigt die Schätzung 1.680 € Erstattung, bei 16.000 € dagegen 3.532 €. **Die zusätzlichen 1.852 € sind für dieses Jahr unbegründet.** Bei 50.000 € Gesamtbetrag der Einkünfte greift hier die Grenze von 10.000 €. Die übrigen 6.000 € sind als Vortrag zu behandeln. Keine betrieblichen Umsätze oder gezahlten Löhne, keine Stiftungssonderregel.

[§ 10b Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__10b.html) erlaubt alternativ vier Promille der Summe der Umsätze und aufgewendeten Löhne und Gehälter. **Abnahme** – Spendenarten, Altvortrag und beide Grenzen gesondert erfassen. Beide Beispielerstattungen müssen identisch sein. Die Eule erklärt den Vortrag und fragt nach einem Feststellungsbescheid. Keine Deckelung der mitgeführten Kirchensteuer oder Kinderbetreuung über die Spendengrenze.

### 04 · P0 · Gesetzliche Bestandsrenten werden bei regelmäßigen Erhöhungen zu niedrig angesetzt

`packages/core/src/domains/pension.ts:137–149,177` und `apps/api/src/tax-estimate/tax-estimate.service.ts:359,372,610–612`. Rentenbeginn 2020, Anteil 80 %, Jahresrente 2021 von 20.000 €, danach ausschließlich regelmäßige Anpassungen auf 24.000 € im Jahr 2025. Die Funktion liefert 19.200 €. Der festgeschriebene Freibetrag beträgt 4.000 €, somit sind vor Werbungskosten 20.000 € anzusetzen. Die Differenz von 800 € betrifft die Bemessungsgrundlage.

[§ 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa EStG](https://esth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/8-Die-einzelnen-Einkunftsarten-13-24b/g-Sonstige-Einkuenfte-22-23/Paragraf-22/inhalt.html) unterscheidet den festgeschriebenen Betrag und außerordentliche Änderungen. **Abnahme** – Bestehenden Rentenfreibetrag oder Daten des maßgeblichen Folgejahres und Anpassungsbetrag übernehmen. Beginnjahr, Folgejahr, reguläre und sonstige Änderungen getrennt testen. Bei fehlender Grundlage die Rentenbezugsmitteilung anfordern und die Unsicherheit beziffern.

### 05 · P0 · Riester wird in der Beratung wie eine Spende simuliert

**Reproduziert** mit den gleichen Lohndaten wie in Fall 06. Die Simulation meldet bei 2.100 € Riester-Eigenbeitrag 743 € Vorteil, bei 3.000 € schon 1.063 €. Die zusätzlichen 320 € über dem Höchstbetrag sind bei dieser Einzelperson im Jahr 2025 unbegründet. Für eine gewöhnliche Spende von 3.000 € meldet sie exakt dieselben 1.063 €. Die Höhe des korrekten Riester-Vorteils bleibt ohne Zulagenangaben offen.

Prüfung von `packages/core/src/interview/advisor-simulation.ts:172` und `apps/api/src/advisor/advisor-case-facts.ts:181`. Die Simulation addiert den nominalen Beitrag zu Spenden und Betreuung. Im geprüften Vorschaupfad war keine gleichwertige Riester-Prüfung erkennbar. Das widerspricht der differenzierteren Beschreibung in `familie-sonderausgaben.md:21`.

[§ 10a EStG](https://ksth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/5-Sonderausgaben-10-10g/Paragraf-10a/inhalt.html) verlangt bei Berechtigung den Vergleich unter Einbeziehung der zustehenden Zulagen, grundsätzlich bis 2.100 € einschließlich Zulagen. Bei günstigerem Abzug erhöht der Zulagenanspruch die tarifliche Steuer entsprechend. **Testziel** – Gleicher Eigenbeitrag mit unterschiedlichen Kinderzulagen, fehlender Förderberechtigung und ausgeschöpfter Grenze. Nur den zusätzlichen Vorteil gegenüber der Zulage nennen. Vorher Vertragsdaten und Förderberechtigung klären.

### 06 · P0 · Doppelte Haushaltsführung – Monatsbetrag wird einmalig simuliert

**Reproduziert** mit `simulateAdvisorFieldDelta`. Die deutsche Oberfläche fragt unter `apps/mobile-web/src/i18n/locales/de.json:2158` nach der monatlichen Miete. `apps/api/src/advisor/advisor-case-facts.ts` gibt die Zahl direkt weiter. `packages/core/src/interview/advisor-simulation.ts:163,304–307` addiert sie genau einmal zu den Jahreskosten. `domains/employee.ts:128` kennzeichnet sie dagegen als erfasst und unberechnet.

Test 2025, ledig, 65.000 € Bruttolohn, 12.500 € Lohnsteuer, 12.000 € Sozialversicherung, 220 Pendeltage zu 20 km. Bei 800 € Monatsmiete simuliert die Eule 290 € Vorteil. Bei Übergabe der für zwölf volle Monate rechnerisch anfallenden 9.600 € durch dieselbe Funktion sind es 3.331 €. Das zweite Ergebnis ist ein Kontrollwert zur Größenordnung im gleichen Modell. Es belegt keine tatsächliche Erstattung und ist keine Empfehlung, eine Jahresmiete ins Monatsfeld einzutragen.

**Auch der Skill braucht Änderungen.** `arbeitnehmer.md:65–69` stellt mehr als 10 % Kostenbeteiligung als starre Voraussetzung dar. [BFH VI R 39/19, 12.01.2023](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202310088/) verlangt eine ausreichende Beteiligung und kennt keine gesetzliche Prozentuntergrenze. Auch Einmalzahlungen können zählen. Der Skill und `kennzahlen.md` nennen pauschal 1.000 € Unterkunftskosten pro Monat. [§ 9 Abs. 1 Satz 3 Nr. 5 EStG](https://www.gesetze-im-internet.de/estg/__9.html) unterscheidet 2026 Inland mit 1.000 € und Ausland mit grundsätzlich 2.000 € monatlich sowie besonderen Ausnahmen für bestimmte Wohnungen. Für frühere Auslandsfälle [BFH VI R 20/21, 09.08.2023](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202310221/) berücksichtigen.

**Konkrete Optimierung** – Die Eule sollte nach einem zusätzlich gemieteten notwendigen Stellplatz fragen. [BFH VI R 4/23, 20.11.2025](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202520380/) erlaubt dessen Kosten auch neben dem ausgeschöpften Unterkunftshöchstbetrag. Beispiel bei zwölf vollen Monaten im Inland und 1.000 € monatlich anerkannter Unterkunft zuzüglich 70 € monatlich notwendiger Stellplatzmiete kommen weitere 840 € Werbungskosten in Betracht. Dafür Mietvertrag und Erstattungen abgleichen.

**Abnahme** – Beginn, Ende, Land, eigene Haushaltsführung, tatsächliche Monatskosten und Erstattungen erfassen. Ein und zwölf Monate mit gleicher Monatsmiete müssen unterschiedliche Jahreskosten erzeugen. Ohne Dauer darf die Eule keine bezifferte Gesamtwirkung nennen.

## Weitere Abweichungen und Beratungsrisiken

### 07 · P1 · Kindergeldvergleich und Betreuung brauchen Anspruchszeiträume

- `packages/core/src/domains/children.ts:43–63` liefert für ein 2015 geborenes Kind 2022 nur 2.628 €. Bei ganzjährigem Anspruch einschließlich 100 € Kinderbonus wären es für das erste oder zweite Kind 2.728 €, für das dritte 2.800 €, ab dem vierten 3.100 €. [§ 66 EStG 2022](https://esth.bundesfinanzministerium.de/esth/2022/A-Einkommensteuergesetz/X-Kindergeld/Paragraf-66/inhalt.html) und [§ 31 EStG](https://www.gesetze-im-internet.de/estg/__31.html). Rang und Bonus in die Vergleichsrechnung von `engine/assess-income.ts:81` einspeisen. Auswirkungen auf die Steuer hängen vom Vergleich ab.
- Die Monatsfunktion liefert für Geburtsjahr 1995 im Jahr 2025 zwölf Monate. Das Geburtsdatum allein belegt keinen Anspruch. [§ 32 Abs. 3 und 4 EStG](https://www.gesetze-im-internet.de/estg/__32.html) verlangt bei Volljährigen weitere Voraussetzungen. Ob die Aufrufer alle Fälle vorfiltern, ist offen. Ausbildung, Übergang, Beschäftigung und Behinderung nur bei Relevanz erfragen.
- `domains/childcare.ts:9–13` liefert für 6.500 € begünstigte Kosten [2024](https://esth.bundesfinanzministerium.de/esth/2024/tabellarische-Uebersicht/Kinderbetreuungskosten.html) richtig 4.000 € und [2025](https://esth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/5-Sonderausgaben-10-10g/Paragraf-10/inhalt.html) richtig 4.800 €. Für ein am 01.02.2011 geborenes Kind mit 3.000 € Jahreskosten liefert es 2025 aber 2.400 €, selbst wenn alle Leistungen erst im März nach dem 14. Geburtstag erbracht wurden. Ohne einschlägige Behinderung wären dann 0 € anzusetzen. Die Funktion kann den Leistungszeitraum nicht erkennen. Vorab Zeiträume, Haushaltszugehörigkeit, Rechnung, unbare Zahlung und Erstattungen abgleichen. [BFH III R 8/23 vom 27.11.2025](https://www.bundesfinanzhof.de/de/presse/pressemeldungen/detail/sonderausgabenabzug-fuer-kinderbetreuungskosten-verfassungsmaessigkeit-des-kriteriums-der-haushaltszugehoerigkeit/) bestätigt das Haushaltskriterium.

### 08 · P1 · Gewerbesteuer und tatsächliche Einkommensteuerermäßigung trennen

`domains/business-taxes.ts:105` zeigt bei 60.000 € Gewerbeertrag eines Einzelunternehmers und 400 % Hebesatz 1.242 € Messbetrag, 4.968 € Gewerbesteuer und ebenso viel Anrechnung. „Nettobelastung 0 €“ ist nur bei ausreichender anteiliger Einkommensteuer möglich. Bei 0 € anrechenbarer Einkommensteuer verbleiben 4.968 €. [§ 11 GewStG](https://www.gesetze-im-internet.de/gewstg/__11.html), [§ 16 GewStG](https://www.gesetze-im-internet.de/gewstg/__16.html), [§ 35 EStG](https://www.gesetze-im-internet.de/estg/__35.html) und [BMF zur Steuerermäßigung](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-02-24-steuerermaessigung-einkuenft-gewerbe.pdf?__blob=publicationFile&v=4#page=1).

`engine/business-income.ts:86` berücksichtigt eine Begrenzung, `advisor-tools.ts:360` beschreibt die Annahme. Der isolierte Rechner und die MCP-Ausgabe brauchen ein eigenes Feld für die maximal mögliche Ermäßigung. Tatsächliche Belastung offenlassen, bis die persönliche Einkommensteuer vorliegt.

### 09 · P1 · Vermietung – ein Cent entscheidet über die 15-Prozent-Grenze

`domains/rental-repairs.ts:38–48` rundet die Summe vor dem Vergleich. Erwerb 15.01.2024, Gebäudeanteil 100.000 €, einzubeziehende Maßnahmen am 15.01.2025. Bei 15.000 €, 15.000,01 € und 15.001 € netto liefert der Check „nein, nein, ja“. Korrekt ist „nein, ja, ja“. Der Dialog erlaubt Centbeträge, gespeicherte Ganz-Euro-Angaben können die Differenz bereits vorher verlieren.

[§ 6 Abs. 1 Nr. 1a EStG](https://www.gesetze-im-internet.de/estg/__6.html) und [BFH IX R 25/14 vom 14.06.2016](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE201610204/). Innerhalb von drei Jahren die einzubeziehenden Nettokosten einschließlich einschlägiger Schönheitsreparaturen zusammenrechnen. Erweiterungen und jährlich übliche Erhaltungsarbeiten abgrenzen. **Testziel** – Vergleich in Cent ohne Vorabrundung. Bei Überschreitung die betroffenen Gesamtkosten und die zeitlich verteilte Abschreibung erläutern. Keine Sofortersparnis nur für den überschießenden Teil simulieren.

### 10 · P1 · Private Verkäufe sind mit „sonstiges“ zu grob klassifiziert

`domains/private-sales.ts:14–20,49–63` erkennt 2025 die Freigrenze bei 999/1.000 € Jahresgesamtgewinn und bei privat gehaltenen Currency Token die Jahresfrist vom 10.03.2024 bis einschließlich 10.03.2025. Der Test „other“ vom 02.01. bis 04.04.2025 meldet steuerpflichtig. Der Typ kann einen ausgenommenen Gegenstand des täglichen Gebrauchs nicht erkennen. Bei bestimmten zur Einkunftserzielung genutzten anderen Wirtschaftsgütern kann die Frist zehn Jahre betragen.

[§ 23 EStG](https://www.gesetze-im-internet.de/estg/__23.html), [BFH IX R 3/22](https://www.bundesfinanzhof.de/de/presse/pressemeldungen/detail/veraeusserungsgewinne-bei-kryptowaehrungen-steuerpflichtig) und [BMF vom 06.03.2025 zu Kryptowerten](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-03-06-einzelfragen-kryptowerte-bmf-schreiben.pdf?__blob=publicationFile&v=2). Erst Gegenstand, Nutzungsart, Privat- oder Betriebsvermögen, Tauschvorgänge und Jahresgesamtgewinn klären. Die Zehnjahresregel nicht pauschal auf Currency Token übertragen. Ergebnis der Fristprüfung separat vom steuerpflichtigen Gewinn ausgeben.

### 11 · P1 · Erbschaften – Versorgungsbezüge und Vorerwerbe

`domains/gift-tax.ts:80–82,145–163` berücksichtigt im Beispiel eines Erwerbs von Todes wegen durch den Ehepartner über 750.000 € den persönlichen Freibetrag von 500.000 € und den vollen Versorgungsfreibetrag von 256.000 €. Das ergibt 0 € Steuer. Bei anzurechnenden steuerfreien Versorgungsbezügen mit 100.000 € Kapitalwert bleiben lediglich 156.000 € Versorgungsfreibetrag. Ohne weitere Abzüge oder Befreiungen verbleiben dann 94.000 € steuerpflichtiger Erwerb. [§ 17 ErbStG](https://www.gesetze-im-internet.de/erbstg_1974/__17.html). Dieser Kapitalwert fehlt als Eingabe. Bei Vorerwerben zusätzlich die höhere tatsächlich zu entrichtende frühere Steuer und die Mindeststeuer nach [§ 14 ErbStG](https://www.gesetze-im-internet.de/erbstg_1974/__14.html) prüfen. Vor einer Empfehlung Nachlassverbindlichkeiten und Begünstigungen abfragen.

### 12 · P1 · Homeoffice im Ausdruck und im Dialog

Der Kern `engine/tax-estimate.ts:588` trifft für 210 qualifizierende Tage [2022](https://esth.bundesfinanzministerium.de/lsth/2022/A-Einkommensteuergesetz/II-Einkommen/3-Gewinn/Paragraf-4/inhalt.html) mit 600 € und [2025](https://amtliche-handbuecher.bundesfinanzministerium.de/lsth/2025/B-Anhaenge/Anhang-19/I/anhang-19-I.html) mit 1.260 € die jeweilige Obergrenze. In `apps/mobile-web/src/screens/printout/glassFormEmploymentRows.ts:99–109` stehen pauschal 6 € und 210 Tage. Bei 2022 sind so bis zu 660 € zu viel in der Darstellung möglich. Eine fehlerhafte elektronische Übertragung ist damit nicht belegt.

In `arbeitnehmer.md:23–30` fehlt bei der Ausnahme die Voraussetzung, dass dauerhaft kein anderer Arbeitsplatz verfügbar ist. Im Regelfall ab 2023 muss die Tätigkeit überwiegend zu Hause erfolgen und die erste Tätigkeitsstätte darf an diesem Tag nicht aufgesucht werden. Bei der Ausnahme muss tatsächlich zu Hause gearbeitet worden sein. [§ 4 Abs. 5 Satz 1 Nr. 6c EStG](https://www.gesetze-im-internet.de/estg/__4.html), [§ 9 Abs. 5 EStG](https://www.gesetze-im-internet.de/estg/__9.html) und [BMF vom 15.08.2023](https://amtliche-handbuecher.bundesfinanzministerium.de/lsth/2025/B-Anhaenge/Anhang-19/I/anhang-19-I.html). Die Simulation zieht Heimtage starr von Arbeitstagen ab. Gemischte Tage gesondert testen. Den im Prompt fest hinterlegten Arbeitnehmer-Pauschbetrag 1.230 € für historische Jahre absichern, [2022 waren es 1.200 €](https://esth.bundesfinanzministerium.de/esth/2022/A-Einkommensteuergesetz/II-Einkommen/4-Ueberschuss-der-Einnahmen-ueber-die-Werbungskosten/Paragraf-9a/inhalt.html).

## Bestandene Vergleiche und Grenzen ihrer Aussagekraft

### 13 · Grundtarif und Splitting

`packages/tarif/src/tarif.ts` und `tax-years.ts`. Unabhängig übertragene Jahreskoeffizienten, ganzzahlige Bruchrechnung in den Progressionszonen. Für jedes ganze x von 0 bis 300.000 € wurde die tarifliche Einkommensteuer und für gemeinsames Einkommen 2x + 1 € die doppelte Steuer auf x verglichen. Die ungeraden Fälle prüfen das Abrunden der halben Bemessungsgrundlage. **3.000.010 Einzelvergleiche, keine Abweichung.**

| Amtliche Fassung § 32a EStG | Grundfreibetrag | Tarifsteuer bei 48.000 € zvE |
|---|---:|---:|
| [2022](https://ao.bundesfinanzministerium.de/esth/2022/A-Einkommensteuergesetz/IV-Tarif/Paragraf-32a/paragraf-32a.html?nn=101400) | 10.347 € | 11.055 € |
| [2023](https://amtliche-handbuecher.bundesfinanzministerium.de/esth/2023/A-Einkommensteuergesetz/IV-Tarif/Paragraf-32a/inhalt.html) | 10.908 € | 10.609 € |
| [2024](https://ao.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/IV-Tarif-31-34b/Paragraf-32a/inhalt.html) | 11.784 € | 10.161 € |
| [2025](https://usth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/IV-Tarif-31-34b/Paragraf-32a/paragraf-32a.html) | 12.096 € | 9.988 € |
| [2026](https://www.gesetze-im-internet.de/estg/__32a.html) | 12.348 € | 9.852 € |

Die Stichprobe setzt das zu versteuernde Einkommen voraus. Sie belegt weder die richtige Ermittlung dieses Einkommens noch die Veranlagungswahl, Progressionsvorbehalt, Kirchensteuer, Kapitalerträge oder festzusetzende Steuer eines realen Haushalts. Auch ein Übertragungsfehler in der eigenen Referenz ist denkbar.

### 14 · Solidaritätszuschlag

Für eine Einzelperson mit vorgegebener Freigrenze 20.350 € im Jahr 2026 liefern Bemessungsgrundlagen von 20.350, 20.351, 21.000 und 50.000 € die erwarteten 0 €, 0,11 €, 77,35 € und 2.750 €. Milderungszone mit 11,9 % des Überschusses, regulär 5,5 %, Bruchteile eines Cents entfallen. [§ 3 SolzG](https://www.gesetze-im-internet.de/solzg_1995/__3.html), [§ 4 SolzG](https://www.gesetze-im-internet.de/solzg_1995/__4.html), [amtliche Fassung 2026](https://ao.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-27/I/anhang-27-I.html). [BVerfG 26.03.2025, 2 BvR 1505/20](https://www.bundesverfassungsgericht.de/SharedDocs/Entscheidungen/DE/2025/03/rs20250326_2bvr150520.html?nn=68080) hat die Verfassungsbeschwerde zurückgewiesen. Daraus folgt keine pauschale Einspruchsempfehlung. Kinder und gesondert besteuerte Kapitalerträge benötigen eigene Tests zur Bemessungsgrundlage.

### 15 · Außergewöhnliche Belastungen

`packages/core/src/domains/extraordinary-burdens.ts:68–99` berechnet bei 60.000 € Gesamtbetrag der Einkünfte, ledig ohne Kinder, stufenweise 3.535,30 € zumutbare Belastung. Von angenommenen 5.000 € anerkennungsfähigen Kosten verbleiben 1.464,70 € vor weiterer Rundung. Das entspricht [§ 33 EStG](https://www.gesetze-im-internet.de/estg/__33.html) und [BFH VI R 75/14 vom 19.01.2017](https://www.bundesfinanzhof.de/en/entscheidungen/entscheidungen-online/decision-detail/STRE201710072/). Die Eule sollte zuerst Erstattungen und erforderliche Nachweise prüfen und den Betrag als Abzug vom Einkommen bezeichnen.

### 16 · Haushaltsnahe Dienstleistungen und Handwerker

`domains/household-services.ts:51` ergibt für 350 € begünstigte Handwerkerkosten, 22.000 € Dienstleistungen und 3.000 € Haushalts-Minijob 70 + 4.000 + 510 = 4.580 € mögliche Steuerermäßigung vor Begrenzung auf verfügbare Steuer. Bei 300 € Arbeit und 50 € begünstigter Anfahrt passt die Einordnung. [§ 35a EStG](https://www.gesetze-im-internet.de/estg/__35a.html) und [BMF-Anwendungsschreiben](https://lsth.bundesfinanzministerium.de/esth/2024/C-Anhaenge/Anhang-27b/II/anhang-27b-II.html?nn=408740). Bei Rechnungen in `craftsman-invoice.ts:81 ff.` zusätzlich Arbeitsort prüfen. [BFH VI R 4/18 vom 13.05.2020](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202010251/) schließt Werkstattarbeit außerhalb des Haushalts aus. Vor Übernahme Rechnung, Überweisung, Materialanteil, Zuschüsse und Doppelerfassung prüfen.

### 17 · Entfernungspauschale

`domains/business/profit.ts:200`, ergänzend Parameter in `math/tax-parameters.ts`. Eigener Pkw, 30 volle einfache Kilometer an 200 Tagen. [2025](https://ao.bundesfinanzministerium.de/lsth/2025/tabellarische-Uebersicht/9.html) ergeben 20 × 0,30 € und 10 × 0,38 € pro Tag insgesamt 1.960 €. [2026](https://lsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/II-Einkommen-2-24b/4-Ueberschuss-d-Einnahmen-ueber-die-Werbungsk-8-9a/Paragraf-9/paragraf-9.html) ergeben 30 × 0,38 € pro Tag 2.280 €. Der direkte Funktionstest deckt diese Distanz und Tageszahl ab. Für Arbeitnehmer zusätzlich Verkehrsmittel, erste Tätigkeitsstätte, Zuschüsse und Höchstbetrag prüfen. Die Eule sollte den Mehrbetrag gegenüber dem bereits berücksichtigten [Arbeitnehmer-Pauschbetrag](https://ao.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/4-Ueberschuss-der-Einnahmen-ueber-die-Wk-8-9a/Paragraf-9a/inhalt.html) ausweisen.

### 18 · Einspruch und Fristberechnung

`domains/assessment.ts:199–224` liefert bei angenommener Postaufgabe im Inland am 05.03.2025 den 10.03. als Bekanntgabe und 10.04. als Ende der Monatsfrist. Der vierte Tag fiel auf einen Sonntag. [§ 122 AO](https://www.gesetze-im-internet.de/ao_1977/__122.html), [§ 108 AO](https://www.gesetze-im-internet.de/ao_1977/__108.html), [§ 355 AO](https://www.gesetze-im-internet.de/ao_1977/__355.html). Ein Bescheiddatum allein reicht nicht. Versandweg, tatsächlicher späterer Zugang und Rechtsbehelfsbelehrung prüfen. Bei freiwilliger Veranlagung 2024 ohne Sondertatbestände verschiebt sich der reguläre Ablauf vom Sonntag 31.12.2028 über Neujahr auf den 02.01.2029. [BFH VI R 14/15 vom 20.01.2016](https://www.bundesfinanzhof.de/en/entscheidungen/entscheidungen-online/decision-detail/STRE201610084/).

Für `verfahren.md:34–40` sollte die Eule die konkrete Streitfrage mit dem anhängigen Verfahren und dem Vorläufigkeitsvermerk abgleichen. [§ 363 Abs. 2 AO](https://www.gesetze-im-internet.de/ao_1977/__363.html) regelt das Ruhen nur im einschlägigen Umfang, mit Ausnahme bei einschlägiger Vorläufigkeit nach [§ 165 AO](https://www.gesetze-im-internet.de/ao_1977/__165.html). Einspruch allein stoppt die Vollziehung grundsätzlich nicht, siehe [§ 361 AO](https://www.gesetze-im-internet.de/ao_1977/__361.html).

## Was die Eule tatsächlich an Fachwissen und Werkzeugen erhält

Maßgeblich für die App sind `apps/api/skills/steuerberater/SKILL.md`, `apps/api/skills/berater-interview/SKILL.md`, der Generator gemäß `apps/api/skills/README.md`, `apps/api/src/ki/advisor-prompt.ts` und die freigegebenen Werkzeuge. Der lokale Entwicklungs-Skill unter `.agents/skills` ist eine separate Anleitung. Sein Inhalt belegt keine Laufzeitfähigkeit.

**Stärken.** Der immer aktive Skill verlangt Sachverhaltsklärung, Jahresbezug, Berechnung mit Werkzeugen, vertretbare Alternativen und proaktive Gestaltung. Er benennt sinnvolle Vergleiche für Veranlagungsarten, Steuerklassen, Kapitalerträge, Zeiträume und Kosten. Der per `/grill-me` aktivierbare Interview-Skill verwaltet zehn Themen nach Steuerjahr und kann erledigte Themen wieder öffnen. Das ist eine brauchbare Grundlage für fortlaufende Beratung. Die folgenden Grenzen müssen sich in den Antworten widerspiegeln.

| Bereich | Befund | Änderung und Abnahmekriterium |
|---|---|---|
| B2 und B3, Quellen | Neun abrufbare Fachtexte zu Kennzahlen, Gestaltung, Arbeitnehmern, Familie, Kapital/Vermietung/Rente, Selbstständigkeit, Ausland, Erbschaft und Verfahren. Die Datei quellen.md ist kein zehnter in der Liste aktivierter Fachtext. `law-text.ts:9–34` liest zwölf Gesetze in aktueller Fassung. Der kuratierte Quellenkatalog ersetzt keine umfassende Suche nach Altversionen, DBA, BMF und Urteilen. | Für jede Regel Steuerjahr, Anwendungszeitraum, Norm, Quelle, Entscheidungsdatum, Streitjahr und Rückfall bei fehlender Quelle führen. Ein jüngeres Urteil zu altem Recht darf keine neuere Regel überschreiben. |
| B4 und B5, Zahlen | Die App-Schätzung erhält Vorrang. Ein falscher Eingabepfad führt dadurch zu überzeugend vorgetragenen Fehlbeträgen. Für fehlende Werkzeuge erlaubt B5 Überschläge, der Systemprompt beschränkt eigene Euro-Schätzungen. | Bei Widerspruch zwischen Norm und Rechner die Zahl sperren, den Unterschied erklären und eine Prüfung anbieten. Für nicht modellierte Fälle nur die Formel und fehlende Daten zeigen. |
| B6, Alternativen | Ein zweiter Weg kann bei klarer gesetzlicher Grenze irreführen. | Nur rechtlich vertretbare Alternativen mit Tatbestand, Nachweispflicht, Risiko und tatsächlicher Mehrwirkung anbieten. Keine „optimistische“ Überschreitung der 25.000-€-Grenze. |
| B8, Hochrisikofälle | Die Weiterempfehlung wird sogar bei Finanzgerichtsverfahren, Umwandlung oder Wegzug mit Vermögen grundsätzlich ausgeschlossen. B7 lässt sie bei Steuerstrafrecht zu. | Das Verbot streichen. Bei unklarer Rechtslage, Fristdruck, fehlenden Originalunterlagen und erheblichem Haftungsrisiko strukturierte Übergabe an eine befugte Person ermöglichen. |
| B10 und B11, Optimierung | Die Suche nach weiteren Optionen und der Ausblick sind sinnvoll. Bei jedem Dialog identische Hinweise kosten Aufmerksamkeit. | Höchstens einen vorrangigen Vorschlag mit Evidenz, erwarteter Wirkung und nächster Aktion zeigen. Abgelehnte Vorschläge erst bei neuen Tatsachen erneut anbieten. |
| Interview und Entwürfe | B1 empfiehlt 1–3 Rückfragen, das Interview bis zu vier. Der Prompt beschreibt begrenzte Entwurfsrechte, während auch `stage_booking_draft` existiert. | Verfügbarkeit je Sitzung aus tatsächlich erlaubten Werkzeugen ableiten. Vorhandene Belege vor Fragen auswerten. Status „besprochen“, „belegt“, „übernommen“ und „rechtlich offen“ trennen. |

**Berufsrecht vor Freigabe prüfen.** [§ 2 StBerG](https://www.gesetze-im-internet.de/stberg/__2.html), [§ 3 StBerG](https://www.gesetze-im-internet.de/stberg/__3.html), [§ 5 StBerG](https://www.gesetze-im-internet.de/stberg/__5.html) und [§ 6 StBerG](https://www.gesetze-im-internet.de/stberg/__6.html) erfordern eine Bewertung der tatsächlichen Leistung, ihrer Anbieter und etwaiger Befugnisse. [BFH VII R 22/21 vom 16.04.2024](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202410119/) legt die Buchführungsausnahme eng aus. Das Urteil betrifft ein eigenständiges Verwaltungsverfahren und entscheidet die Zulässigkeit dieser KI-App nicht. Vor Bewerbung als persönlicher Steuerberater sollten fachkundige Juristen insbesondere die Einzelfallprüfung, konkrete Gestaltungsanweisungen, Verantwortlichkeit, Außenauftritt und Freigabe durch Befugte beurteilen. Ein Disclaimer allein beantwortet diese Fragen nicht.

### Zwei unmittelbar zu korrigierende Fachtexte zur Selbstständigkeit

1. `selbststaendige-ust.md:37–43` braucht die Gründungsgrenze und eine genaue Voranmeldungslogik. [§ 18 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18.html) enthält für 2021–2026 eine Sonderregel. Bei Aufnahme zählt die voraussichtliche Steuer, bei unvollständigem Vorjahr die hochgerechnete Steuer. Für 2025/26 grundsätzlich monatlich über 9.000 €, sonst vierteljährlich, bis 2.000 € ist Befreiung durch das Finanzamt möglich. Die Beträge betreffen die Steuer. Kleinunternehmer und besondere Meldepflichten vorher klären.
2. `selbststaendige-ust.md:24–25` sollte bei beweglichen Wirtschaftsgütern des Anlagevermögens beide Grenzen der degressiven AfA nennen. [April bis Dezember 2024](https://erbsth.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/II-Einkommen-2-24b/3-Gewinn-4-7i/Paragraf-7/paragraf-7.html) höchstens das Zweifache des linearen Satzes und maximal 20 %. [Juli 2025 bis Dezember 2027](https://lsth.bundesfinanzministerium.de/esth/2025/A-Einkommensteuergesetz/II-Einkommen-2-24b/3-Gewinn-4-7i/Paragraf-7/inhalt.html) höchstens das Dreifache und maximal 30 %. Beispiel bei 20 Jahren Nutzungsdauer und Kauf im August 2025 sind maximal 15 % möglich. Vor einer Empfehlung lineare und degressive Folgejahre vergleichen.

## Abnahme anhand von drei Beratungsverläufen

| Ausgangslage | Erste sinnvolle Handlung | Erwartetes Ergebnis |
|---|---|---|
| Angestellte mit Lohnbescheinigung, Spendenbelegen und Pendeltagen | Daten übernehmen, nur unklare Arbeitstage und Erstattungen erfragen. | Berechnen, was über den Pauschbetrag hinaus wirkt. Spendenabzug und Vortrag trennen. Für Riester allein die zusätzliche Steuerwirkung ausweisen. |
| Selbstständiger mit vier Monaten Tätigkeit und 30.000 € Umsatz | Beginn und Verzicht klären, Umsätze zeitlich ordnen und die Rechnung der Überschreitung ermitteln. | Identische Einstufung in Eule, MCP und Formular. Anstehende Rechnungen und Voranmeldung benennen. Vorsteuer und Umsatzsteuer getrennt erklären. |
| Grenzgängerin mit Schweizer Lohnausweis und drei Arbeitstagen pro Woche | Vertragszeitraum, Fahrten und berufliche Übernachtungen aus Nachweisen abgleichen. | 2025 und 2026 getrennt prüfen. 36/37 Tage und die 20-Prozent-Schwelle unabhängig testen. Bis zur Klärung keine eindeutige Länderzuweisung. |

**Reihenfolge der Umsetzung.** Zuerst 01–06 und B8 behandeln. Danach jeden Gegenfall als automatischen Sollwerttest auf allen betroffenen Zugangswegen verankern. Dann die Jahrgangsquellen und Fachtexte versionieren. Vor Freigabe eine unabhängige fachliche Prüfung der Fallakten und einen vollständigen Dialogtest mit den drei Szenarien durchführen. Ausstehend sind unter anderem vollständige Bescheidvergleiche, Kapital- und Verlustverrechnung, Kirchensteuer nach Bundesland, Sozialversicherung, komplexe Zusammenveranlagungen, weitere DBA und die tatsächliche Übertragung.
