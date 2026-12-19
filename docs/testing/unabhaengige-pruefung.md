# Unabhängige Prüfung für SteuerEule

Diesen Auftrag in einem neuen Codex-Thread ohne Gesprächsverlauf starten. Alternativ kann der koordinierende Thread getrennte Unteragenten mit `fork_turns="none"` einsetzen. Pro Prüfer einen eigenen Checkout und eigene synthetische Daten verwenden. Ein neuer Thread allein verhindert keinen Zugriff auf Kommentare oder Arbeitsdateien.

## Kopiervorlage

```text
Prüfe SteuerEule unabhängig. Basis ist <BASE-SHA>, Prüfling <HEAD-SHA>.
Verbindlich sind die folgenden Nutzerziele und Akzeptanzkriterien
<KRITERIEN AUS DEM URSPRÜNGLICHEN TICKET OHNE LÖSUNGSBESCHREIBUNG>.
Deine Rolle ist <Nutzerwege | Fachlogik | Architektur>.

1. Verifiziere beide Commit-IDs. Benutze einen isolierten Checkout auf HEAD,
   eine eigene lokale Testdatenbank und nur synthetische Unterlagen. Keine
   Produktivzugänge, Modellaufrufe, echten Steuerdaten oder Einreichungen.
   Ändere keinen Produktcode. Halte eigene Tests außerhalb des PR-Diffs.
2. Lies zunächst weder PR-Diskussion, Implementierungsplan, Committexte,
   Diff, bestehende Tests noch CI-Ergebnisse. Formuliere zu jedem Kriterium
   eine widerlegbare Aussage, einen unabhängigen Sollwert, zwei Varianten
   und eine Negativkontrolle. Schreibe die Erwartungen vor dem ersten Lauf auf.
   Nutze für rechtliche Annahmen aktuelle amtliche Quellen. Kennzeichne
   unsichere Auslegungen, trenne sie von Programmfehlern.
3. Probiere die wichtigsten Fälle tatsächlich aus. Für Nutzerwege im Browser
   jeden Fall einzeln, nacheinander und mit sichtbaren Klicks ausführen.
   Für Fachlogik dieselben Eingaben unabhängig berechnen und über API, Import,
   Schätzung, PDF, lokalen Chat und MCP verfolgen. Für Architektur zuerst
   die Systemgrenzen testen und danach die maßgeblichen ADRs prüfen.
   Ein Modultest belegt keinen vollständigen Bedienweg.
4. Versuche gezielt, den ersten Erfolg zu widerlegen. Nimm zwei Datenquellen,
   korrigiere eine, wechsle den Eingabeweg, ziehe eine Quelle zurück. Lade neu,
   wiederhole denselben Auftrag nach verlorener Antwort und prüfe das Vorjahr
   sowie das jeweils andere Konto. Zerlege Summen in ungerade Teilbeträge,
   vertausche deren Reihenfolge und führe sie wieder zusammen. Teste explizite
   Null, fehlende Werte, widersprüchliche Zeilen, Zwischen- und Gesamtsumme,
   Prozent- und Währungsangaben. Prüfe Cent und Rappen ohne Gleitkommarechnung.
5. Friere die ersten Beobachtungen ein. Erst jetzt lies den Diff mit
   git diff <BASE-SHA>...<HEAD-SHA>, die vorhandenen Tests und den Code.
   Wiederhole den kleinsten Fehlerfall auf Basis und HEAD. Prüfe, ob die
   Auswirkung an einer zweiten Schnittstelle sichtbar wird. Prüfe genau
   einen benachbarten Fall, der weiterhin funktionieren muss.
6. Berichte je Befund Kriterium, Priorität, Eingaben, reproduzierbare Schritte,
   Soll, Ist, Auswirkung, Beleg, Commit und Fundstelle. Trenne ausgeführt,
   nur gelesen, nicht geprüft und blockiert. Melde auch erfolglose Versuche
   und ungetestete Risiken. Vermeide pauschale Freigaben.
```

## Ablauf im Team

1. Die koordinierende Person bestimmt die Commits mit `git rev-parse origin/main HEAD` und kopiert nur die ursprünglichen Kriterien. Prüfer arbeiten getrennt. Nur ein Prüfer bedient die Browserfälle in der vorgegebenen Reihenfolge.
2. Nach Abgabe der Erstberichte folgt ein Abgleich mit den anderen Berichten und bisherigen Kommentaren. Jeder echte Fehler bekommt einen Test, der am alten Stand fehlschlägt. Ein Befund ohne Reproduktion braucht eine überprüfbare Begründung.
3. Die Implementierung behebt die Ursache. Der Prüfer wiederholt zuerst den ursprünglichen Fall, dann eine abgewandelte Variante und den Kontrollfall. Erst danach laufen die vereinbarten Browserfälle in der gleichen Reihenfolge und die vollständige CI auf dem neuen Commit.
4. Änderungen am Commit machen den vorherigen Status historisch. Freigabe erfordert einen Nachweis pro Befund und die Kennzeichnung aller offenen Voraussetzungen. Browserautomatisierung und Beobachtung echter Nutzer getrennt ausweisen.

## Feste Gegenproben nach dem freien Durchgang

| Versuch | Erwartung |
| --- | --- |
| Beleg übernehmen, Bankliste anlegen, Beleg zurückziehen, weiteren Beleg lesen | Die Liste bleibt maßgeblich. Chat und Posteingang bieten keinen nicht ausführbaren Jahreswert an. |
| Drei gemeinsame Zeilen mit je 1 € Ertrag und 1 Cent Steuer | Einmalig aufteilen. A bekommt 2 € und 2 Cent, B 1 € und 1 Cent. |
| Überschrift mit Jahreszahl, Lohnsteuer und anrechenbare Steuern | Die Jahreszahl ist kein Betrag. Teilsumme und Gesamtsumme bleiben getrennt. |
| Abgabe und Korrektur am selben Tag, identische Rücknahme zweimal | Die erste Abgabe bleibt erhalten. Eine spätere Korrektur hat eine eigene ID. |
| Jahreszeitraum speichern, erneut öffnen und auf Juli bis Dezember kürzen | Automatische Feiertage neu berechnen. Abweichende manuelle Werte bewahren. |
| Schweizer Prämie mit 50 % und CHF 600 | 50 Prozent und 60.000 Rappen getrennt zur Prüfung stellen. |

Die Beispiele erst nach der unabhängigen Runde weitergeben. Getrennte Kontexte reduzieren gemeinsam übernommene Annahmen. Dasselbe Modell kann trotzdem in allen Rollen denselben Fehler übersehen.
