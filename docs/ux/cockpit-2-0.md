# SteuerEule 2.0 im Cockpit

Zu [Entwurf 757](https://github.com/NexusHero/Steuereule/pull/757). Maßgeblich für die Umsetzung ist der anschließende interaktive Prototyp „SteuerEule 2.0“. Echte Angaben und Belege ersetzen seine Beispieldaten. Die App behält die vorhandenen Wege für Gastzugang, Interview, Eule, Belege, Verlauf, Profil und Abgabe.

## Abnahme

- Auf hellem und limettenfarbenem Grund steht die schwarze Eule, auf dunklem Grund die grüne. Jahr und Hell/Dunkel lassen sich direkt im Cockpit wählen. Auch mobil bleiben Text und Tasten gut lesbar und erreichbar.
- Eine Spanne bleibt sichtbar. Eine Erstattung trägt die helle Signalfarbe, eine Nachzahlung einen ruhigen dunklen Grund. Eine offene Richtung und ein Saldo von null bleiben neutral. Der Rechenweg zeigt die vorliegenden Beträge. Die Schätzung ist kein Bescheid.
- Ein nächster Schritt steht im Vordergrund. Bei einer offenen Zuordnung sollen Quelle, betroffene Person, Jahr, bisheriger Wert und Alternativen erkennbar sein. „Warum ist das wichtig?“ und „Später klären“ helfen ohne stillschweigende Entscheidung. Aufschieben ändert keine Steuerdaten. Eine vertagte Frage bleibt erreichbar.
- Arbeitsweg je Person und Strecke prüfen. Bei einer Abweichung die tatsächliche Tagesliste einsehen, die bisherige Zahl behalten, die Kalenderzahl übernehmen oder eine eigene eintragen. Im Beispiel ergeben 195 gegenüber 210 Fahrtagen bei 35 km zwei verschiedene Spannen.
- Schweizer Familienzulagen im Bruttolohn oder zusätzlich erhalten. Ohne klare Antwort bleibt die Zuordnung offen. Angaben der Partner getrennt behandeln. Keine Rückschlüsse allein aus der Höhe des Lohnes.
- Kaltmiete je Objekt als Jahresbetrag oder aus Monatsmiete und tatsächlichen Monaten prüfen. Nur zulässige volle Jahres-Euro übernehmen. Kein automatischer Faktor zwölf ohne Angabe. Geldbeträge in Euro und Franken anzeigen, über den bestehenden Cent- und Rappenvertrag transportieren.
- Eine Vorschau mit der regulären Schätzung ändert weder Daten noch Fallversion. Erst ausdrückliche Bestätigung speichert den gewählten Wert. Die letzte Änderung kann im geöffneten Jahreskontext rückgängig gemacht werden. Neuere Änderungen dürfen dabei nie verloren gehen. Entscheidungen sind für diesen Besuch im Cockpit nachvollziehbar.
- Unter „Meine Angaben lesen“ die erfassten Werte als verständliche Sätze gegenlesen und über die markierten Stellen bearbeiten. Eine verknüpfte Quelle muss zur Angabe gehören. Fehlende Angaben offen benennen. Von dort weiter zu Bestätigung, Druckprüfung und nach Abgabe zum Bescheidvergleich. Die bestehenden Sperren gelten weiterhin.
- Zur Abnahme gehören unabhängige Prüfungen von Anforderungen und Standards, die Browserfälle 01 bis 28 in Reihenfolge, die zusätzlichen Vergleichsfälle und die tatsächlichen PDF-Ausdrucke einschließlich befüllter Felder. Ausschließlich Testfälle, keine Übermittlung ans Finanzamt.

## Technische Grenze

Die Vorschau verwendet die bestehende Fall-Leseschicht mit einer temporären Änderung und ruft dieselbe Berechnung wie die Jahresansicht auf. Die zusätzliche Abhängigkeit von `tax-estimate` auf `link` nutzt die Berechtigung der Eingabemasken für gemeinsam veranlagte Personen. Die Person im Request ist eine Rolle, keine fremde Benutzerkennung. Sensible Beträge gehören in den Request-Body. Das Lesen wird wie die reguläre Schätzung protokolliert.
