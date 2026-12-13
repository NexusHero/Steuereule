# Abnahme der Bedienbarkeit

Testleitung und Beobachtung arbeiten mit synthetischen Fällen. Mindestens zehn unterschiedliche Personen mit unterschiedlicher Steuererfahrung einladen. Desktop und Mobilgerät, Tastaturbedienung und Personen mit eigener Screenreader-Erfahrung einbeziehen. Den Ablauf vor Beginn erläutern und Einverständnis einholen. Freiwilliger Abbruch ist jederzeit möglich. Keine echten Steuerdaten, Namen oder Aufzeichnungen in den Bericht übernehmen.

## Aufgaben

1. Im Interview den für den vorgegebenen gemischten Fall passenden Weg auswählen und die Auswahl erklären.
2. Im Cockpit eines abgegebenen Falls den Stand und die nächste mögliche Aktion nennen.
3. In den Stammdaten die automatische Speicherung aktivieren. Während der Übertragung die Anschrift korrigieren und nach erneutem Öffnen prüfen.
4. Eine unvollständige IBAN eingeben, den Hinweis erklären, die Eingabe korrigieren und nach simulierter Offlinephase erneut speichern.
5. Mehrere Belege zuordnen. Bei einem vorbereiteten Teilfehler nur die fehlgeschlagenen Zuordnungen wiederholen.
6. In der Druckvorschau eine Angabe finden, zur Eingabe zurückkehren und den korrigierten Wert erneut in der Vorschau prüfen.

Als Erfolg zählt nur eine ohne Hilfe korrekt abgeschlossene Aufgabe. Abbruch einer begonnenen Aufgabe zählt als Misserfolg. Fehlende Beobachtungen gesondert dokumentieren. Kritisch sind unter anderem Datenverlust, unbemerkte Fehlzuordnung und unüberwindbare Bedienbarrieren. Die Testleitung setzt das Fehlermerkmal auch dann, wenn die Person den Fehler später behebt.

## Auswertung

Nach den Aufgaben den unveränderten System Usability Scale (SUS) in der Sprache der Person erheben. Außerhalb des Repositories eine JSON-Liste führen. Je Person enthält ein Eintrag die sechs Wahrheitswerte in Aufgabenreihenfolge unter `tasks`, einen Wahrheitswert unter `critical` und zehn ganzzahlige Antworten von 1 bis 5 in der Originalreihenfolge unter `sus`. Keine Identifikatoren erfassen.

`node scripts/ci/usability.mjs < beobachtungen.json` berechnet die ungewichtete Abschlussquote und den mittleren SUS. Der lokale Zielwert erfordert mindestens zehn vollständige Einträge, mindestens 90 Prozent der Teilnehmenden mit allen sechs Aufgaben gelöst, insgesamt 95 Prozent Aufgabenerfolg, SUS ab 90 und keinen kritischen Fehler. Die Testleitung prüft zusätzlich jede Aufgabe einzeln sowie Fokusfolge, verständliche Ansagen, Rückkehr zum Fehler und Bedienung ohne Maus mit VoiceOver und NVDA. Die Stichprobe ist ein Freigabekriterium für diese Abläufe. Sie belegt keine allgemeine Barrierefreiheit.

Für eine Bestnote die Studie nach Korrekturen mit einer unabhängigen Gruppe wiederholen. Vollständigen Aufgabenerfolg, SUS ab 95 und die manuelle Abnahme für beide Gerätegruppen dokumentieren.
