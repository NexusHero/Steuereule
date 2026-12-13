# Steuereule · Engineering, Sicherheitsmaßnahmen und UX

13. Dezember 2026 · Commit a51f138a · Branch codex/engineering-review

**Gesamt 6,4 von 10.** Für eine Steuer-App wiegen eine irreführende Speicherbestätigung und unsichtbare Teilfehler schwer. Vor einer breiten Freigabe würde ich beide beheben. Die vorhandene Modultrennung trägt diese Änderungen. Ein Umbau der Gesamtarchitektur hat geringere Priorität.

| Kriterium | Gewicht | Punkte | Entscheidender Befund |
|---|---:|---:|---|
| Architektur | 15 % | 8 | Fachkern und Adapter getrennt, Modulzyklen automatisiert geprüft |
| Umsetzung und Korrektheit | 15 % | 6 | Zwei reproduzierte Fehler an der Grenze zwischen UI und Server |
| Clean Code und Wartbarkeit | 15 % | 6 | Gute Typisierung, mehrere voneinander unabhängige Änderungen treffen dieselben Komponenten |
| Effizienz und Performance | 15 % | 6 | Schneller Tarifkern, wiederholte Datenzugriffe bei Schätzung und Belegen |
| Sicherheitsmaßnahmen | 20 % | 7 | Konkrete Kontrollen mit Tests, Wirksamkeit im Betrieb nur teilweise beurteilbar |
| UX | 20 % | 5,5 | Guter Einstieg, unzuverlässige Rückmeldung bei wichtigen Aktionen |

Gewichteter Mittelwert, auf eine Nachkommastelle gerundet. 5 bedeutet funktionierende Standardabläufe mit erheblichen Einschränkungen, 7 steht für gute Umsetzung mit konkretem Nachbesserungsbedarf, 9 setzt belastbare Nachweise auch für Fehlerfälle und Last voraus. Umsetzung bewertet die Zustandslogik, UX deren sichtbare Folgen. Die Gewichtung ist eine fachliche Einschätzung.

## Vor der Freigabe

### 1 · Hohe Priorität · Eine späte Antwort verwirft neuere Eingaben

**Reproduziert** in [MasterDataScreen.tsx, Zeilen 92–111, 167–181 und 335](../../apps/mobile-web/src/screens/master-data/MasterDataScreen.tsx#L167). Straße „Alt“ speichern, die Antwort zurückhalten, „Neu“ eingeben, Antwort für „Alt“ freigeben. Das Feld ist währenddessen editierbar. Der Test bestätigt erst „Neu“, anschließend erscheint „Gespeichert.“ und das Feld zeigt „Alt“. Verloren geht die neuere lokale Eingabe. Ein Verlust bereits gespeicherter Serverdaten wurde nicht beobachtet.

Beim Absenden die Entwurfsversion festhalten. Nur bei unveränderter Version den Entwurf verwerfen. Andernfalls neue Eingaben erhalten und „Weitere Änderungen noch nicht gespeichert“ anzeigen. Die Sonderbehandlung für Einwilligungen mitprüfen. Abnahme erst, wenn die nächste Speicherung „Neu“ sendet und beim Verlassen bis dahin gewarnt wird.

### 2 · Hohe Priorität · Die Sammelzuordnung verschweigt einen Teilfehler

**Reproduziert** in [ReceiptsScreen.tsx, Zeilen 106–120 und 173–181](../../apps/mobile-web/src/screens/receipts/ReceiptsScreen.tsx#L106). Zwei Vorschläge gemeinsam übernehmen. Beide Anfragen gehen ab. Die erste erhält HTTP 500, die zweite HTTP 200. Der in der Einzelzuordnung getestete Fehlerhinweis bleibt aus. Die Schleife verwendet dieselbe Mutation mit einzelnen Rückrufen. Der bisherige Sammeltest prüft nur die abgeschickten IDs.

Alle Ergebnisse einsammeln, Parallelität begrenzen, danach die Liste einmal aktualisieren. Die Oberfläche sollte z. B. „1 von 2 Belegen zugeordnet. Zuordnung für Reise.pdf erneut versuchen“ melden. Beide Abschlussreihenfolgen und einen Doppelklick testen. Nur fehlgeschlagene Einträge wiederholen.

## Architektur und Kosten einer Änderung

Die [TypeScript-Konfiguration](../../tsconfig.base.json) erzwingt unter anderem explizite Behandlung fehlender Indexwerte. Der [Architekturtest](../../apps/api/test/architecture.test.ts#L332) prüft Zyklen und Änderungen der Modulabhängigkeiten. Der [TaxCaseReader](../../apps/api/src/tax-case/repository-tax-case.reader.ts#L45) bündelt den Repository-Zugriff und berücksichtigt die Partnerfreigabe. Diese Grenzen sind sinnvoll und getestet.

Im [Stammdatenbildschirm](../../apps/mobile-web/src/screens/master-data/MasterDataScreen.tsx#L350) liegen neben dem eigenen Entwurf auch Verknüpfung, Person B und Arbeitgeber. Einzelne Funktionen sind schon getrennt. Das eigentliche Problem ist die Verteilung der Regeln für Bearbeiten, Verlassen, Einwilligung und Speichern. Als ersten Schritt diese Übergänge in einem separat testbaren Hook zusammenführen. Partnerverknüpfung unabhängig verschieben. Die Dateilänge allein rechtfertigt keinen Umbau.

## Performance

- [Steuerschätzung, Zeilen 185–204 und 388–402](../../apps/api/src/tax-estimate/tax-estimate.service.ts#L185) liest im gezeigten Pfad für Alleinerziehende mit Kindern die Kinderliste bis zu viermal sequenziell für Betreuung, Entlastung, Anzahl und Kirchensteuer. Der Reader ruft je Lesevorgang das Repository auf. Einmal pro Person und Jahr innerhalb der Berechnung laden, die abgeleiteten Werte mit reinen Funktionen berechnen. Abnahme mit einem Aufrufzähler und unveränderten Ergebnisfällen. Vier Repository-Aufrufe bedeuten nicht zwingend vier physische Datenbankzugriffe.
- [Belegliste](../../apps/api/src/receipt/receipt.service.ts#L204) lädt für jede Seite die Metadaten aller Belege und berechnet Zähler und Vorschläge neu. Das betrifft Metadaten, keine vollständigen Dateien. Bei [5.000 möglichen Belegen](../../packages/core/src/common/product-limits.ts#L17) und [30 je Seite](../../apps/mobile-web/src/lib/receipts/useReceiptInbox.ts#L4) ergeben sich beim vollständigen Durchblättern ohne Änderungen rechnerisch 167 × 5.000 Durchläufe allein in der Zählschleife. Zusätzlich rendert die ScrollView alle bereits geladenen Karten. Mit 30, 300 und 5.000 Einträgen messen, Zähler getrennt aktualisieren und die Liste virtualisieren.
- Der lokale [Tarifbenchmark](../../packages/tarif/src/tarif.bench.ts#L16) ergab im Mittel 0,0067 ms pro Schleife. Der Testname behauptet 100 Stufen, die Schleife von 10.000 bis 100.000 in Tausenderschritten enthält 91. Das misst nur Tarif und Zuschlag. Das [Lastziel](../../.github/workflows/load.yml#L103) von p95 ≤ 1.000 ms je Endpunkt und höchstens 0,5 % Fehlern wurde hier nicht gemessen.

## Sicherheitsmaßnahmen

Bewertet wurden vorhandene Schutzmaßnahmen und deren Nachweise. [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) dient als Orientierung für die Trennung von Anforderungen und Verifikation. Es erfolgte keine ASVS-Zertifizierung oder vollständige Prüfung.

| Bereich | Geprüfte Evidenz | Aussagegrenze |
|---|---|---|
| Produktionsstart | [Globale Eingabevalidierung, Konfigurations- und Rollenprüfungen](../../apps/api/src/main.ts#L75), lokale Konfigurations- und Rollentests bestanden | Keine Aussage über die tatsächlich ausgerollte Konfiguration |
| Partnerdaten | [Jahresbezogene Freigabe](../../apps/api/test/partner-consent.test.ts#L23) und Tests der Einwilligungslogik bestanden | Kein durchgängiger Test mit zwei realen Geräten |
| Nachvollziehbarkeit | [Leseprotokollierung für eigene und gemeinsame Fälle](../../apps/api/test/read-audit-coverage.test.ts#L81) getestet | Aufbewahrung und operative Auswertung nicht geprüft |
| Wiederherstellung | [Backup-Workflow](../../.github/workflows/backup-drill.yml#L12) plant Staging monatlich, Produktion wird manuell angestoßen | Kein aktuelles Produktionsprotokoll verifiziert |

Für eine höhere Bewertung den jüngsten freigegebenen Wiederherstellungsnachweis mit Datum, Dauer, überprüfter Datenkonsistenz und Zielwerten dem Release zuordnen. Fehlende Einsicht in diesen Nachweis bedeutet nicht, dass die Übung ausgeblieben ist.

## UX im Detail

Das [mobile Interview](../../images/screenshots/interview.png) bietet große Antwortflächen und einen sichtbaren Fortschritt. Der [aktuelle Wortlaut](../../apps/mobile-web/src/i18n/locales/de.json#L1616) fordert die Hauptquelle und bietet zugleich „Beides“ bei vier Optionen. Für Angestellte mit Nebenbetrieb ist das widersprüchlich. „Angestellt und selbstständig“ ausschreiben und erklären, wie weitere Einnahmen ergänzt werden können.

Im [Cockpit-Screenshot](../../images/screenshots/cockpit.png) sind Jahr, Schätzung und Spanne schnell erkennbar. „8 fehlen“ konkurriert mit „Erklärung abgegeben“. Aus dem Bild bleibt unklar, ob nach der Abgabe etwas zu tun ist. Bei abgegebenen Fällen den Status und die nächste Aktion vor die Schätzung ziehen und die fehlenden Angaben konkret benennen. Dies ist eine Beobachtung am hinterlegten Bild, kein bestätigter Fehler des aktuellen Builds.

Beim [Ordnerwechsel](../../apps/mobile-web/src/lib/receipts/useReceiptInbox.ts#L28) können alte Karten unter dem neu aktiven Filter stehen bleiben. Der Bildschirm markiert den vorläufigen Datenstand nicht. Zusätzlich prüft der [Leerzustand](../../apps/mobile-web/src/screens/receipts/ReceiptsScreen.tsx#L211) die globale Anzahl. Einen leeren Ordner mit „Keine Belege in diesem Ordner“ und „Alle anzeigen“ erklären. Mit verzögertem Wechsel und leerem Zielordner prüfen.

## Prüfumfang und Reproduktion

3.922 vorhandene Tests in 231 Dateien bestanden lokal mit Vitest 4.1.12. Davon 3.647 im gesamten Core, 132 in Mobile-Web für Architektur, Stammdaten und Belege sowie 143 in der API für Architektur, Schätzung, Produktionskonfiguration, Datenbankrolle, Einwilligung und Leseprotokollierung. Die beiden zusätzlichen Komponententests liefen separat mit simulierten HTTP-Antworten und schlugen wie beschrieben fehl.

[Reproduktionspatch](2026-12-13-repro.patch) fügt die zwei Fälle den vorhandenen Testdateien hinzu. In einem separaten Checkout mit installierten Abhängigkeiten ab Repository-Wurzel ausführen.

```sh
git apply docs/reviews/2026-12-13-repro.patch
cd apps/mobile-web
pnpm exec vitest run src/screens/master-data/MasterDataScreen.test.tsx src/screens/receipts/ReceiptsScreen.test.tsx -t 'preserves edits|reports a partial failure'
```

Stichprobe der bestehenden App, keine reine Branch-Differenz. Keine Änderungen am Produktcode. Keine Live-Nutzerstudie, Geräteprüfung, vollständige E2E-Suite, Lastprüfung, Prüfung der steuerlichen Richtigkeit oder Untersuchung eines Produktivsystems. Unversionierte UX-Entwürfe im ursprünglichen Checkout blieben außen vor.
