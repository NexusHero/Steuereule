# Geldbeträge in Steuerfällen

## Verbindlicher Wert am Übergang

Die Felddefinition in `packages/core/src/interview/money.ts` bestimmt die Einheit.
Parser, Chataktionen, MCP und die Geldfelder der Steuermasken nutzen dieselbe Zuordnung.
Die Höhe des Betrags und der Sitz des Ausstellers sind keine Währungshinweise.

| Original | Strukturierter Betrag | Verschlüsselter Inhalt vor der Feldverschlüsselung |
| --- | --- | --- |
| 1.234,56 EUR | `{"cent":123456}` | `ct1:123456` |
| 1’234.56 CHF | `{"rappen":123456}` | `rp1:123456` |
| 0,01 EUR | `{"cent":1}` | `ct1:1` |

Jeder Betrag hat genau einen ganzzahligen, sicher darstellbaren Wert. Falsche Einheiten, zusätzliche Schlüssel und Bruchteile einer kleinsten Einheit führen zu einem Fehler. Ein Schweizer Betrag in einem Eurofeld erfordert eine gesonderte fachliche Entscheidung. Es findet kein automatischer Devisentausch beim Belegimport statt.

Der allgemeine Rechnungsleser sucht einen Betrag unmittelbar neben einer Währungsangabe und bevorzugt einen klar bezeichneten Gesamtbetrag. Bei uneindeutigen Summen oder mehreren Währungen bleibt die Zuordnung offen. Für Jahresbescheinigungen und Zeilen mit eigener Währung gelten die jeweiligen Fachleser. Die App behält bei Arbeitsmitteln die Cent bis zur Ausgabe oder Schätzung. Die Schrittweite des Zielfelds entscheidet, ob ein Betrag mit Nachkommastellen zulässig ist.

## Schnittstellen

- Die Web-App sendet für die in `taxWire.applies` registrierten Routen `x-tax-money: minor-v1`. Das gilt jeweils für Anfrage und Antwort. Beispiel für das Feld Lohnsteuer bei `PUT /v1/steuerjahre/2025/lstb/lohnsteuer` ist `{"kind":"erfasst","value":{"cent":123456}}`. Beim Veranlagungsvergleich trägt der Query-Parameter die Einheit im Namen. Für 20.000 Euro gilt `zveBCent=2000000`. Eine unzulässige Einheit ergibt HTTP 400 mit `MONEY_UNIT_INVALID`.
- Aufrufe ohne Header verwenden die bisherige Darstellung der v1-API für bereits installierte Clients. Die erzeugten OpenAPI-Modelle und bestehende Domänenfunktionen verwenden teils noch Euro oder Franken. Die Adapter prüfen den Rückweg auf Genauigkeit. Gedruckte Felder, Freitext, Wechselkurse, Prozentsätze und bereits ganzzahlige Buchungszeilen haben eigene Formate.
- MCP v2 gibt bei Geldfeldern `einheit` und `schrittweite` an. Die Schrittweite 1 erlaubt einzelne Cent oder Rappen, 100 verlangt ganze Euro oder Franken. Für diese Felder müssen Clients die obigen Objekte schicken. Berichtswerte tragen die Endungen `Cent` oder `Rappen`. Bestehende Integrationen mit Betragsstrings müssen aktualisiert werden.
- Ein leeres Feld, ein ungeklärter Wert und ein Betrag von null bleiben unterscheidbar. Bei einem Vorschlag wird die Einheit aus seinem Ziel ermittelt, bei einer Rücknahme aus jedem einzelnen betroffenen Feld.

## Bestehende verschlüsselte Daten

1. Vor dem Wechsel eine wiederherstellbare Sicherung prüfen. Sämtliche lesenden und schreibenden Prozesse gemeinsam auf die neue Version bringen. Ein alter Server kann die neuen Markierungen nicht lesen. Für einen Rücksprung ist ein kompatibler Leser oder die Sicherung erforderlich.
2. In der Umgebung des Migrationsjobs mit den bestehenden Feldschlüsseln und gegebenenfalls dem Keystore zuerst `pnpm --filter @steuereule/api backfill:tax-money` ausführen. Ohne Argumente liest das Werkzeug nur. Bei fehlenden Schlüsseln oder unlesbaren Werten endet es mit Fehlerstatus. Die Zusammenfassung enthält nur Anzahlen und betroffene Modelle.
3. Fehler vor dem produktiven Lauf klären. Der ausdrückliche Aufruf `pnpm --filter @steuereule/api backfill:tax-money --apply` schreibt veränderbare Beträge hinter der bestehenden Feldverschlüsselung. Der Job verwendet vorhandene Schlüssel. Die ursprünglichen verschlüsselten Werte sind Teil der Aktualisierungsbedingung. Bei einem Konflikt bleibt der neuere Wert bestehen. Die Zeit der fachlichen Änderung bleibt erhalten.
4. Den Leselauf wiederholen. Zielwerte für `pending`, `conflicts` und `unreadable` sind jeweils null. Beträge mit Versionsmarkierung werden beim erneuten Lauf nicht nochmals skaliert.

Unmarkierte Geldbeträge werden als alte Hauptwährung gelesen, auch wenn sie ganzzahlig sind. Die gespeicherten strukturierten Chatvorschläge nutzen das Präfix `ad1:`, Reparaturpositionen das Feld `betragCent`. Historisch abgegebene Erklärungen bleiben im ursprünglichen Zustand lesbar. Neue Abgabestände kennzeichnen die Einheit ihrer Positionen. Der Job ändert weder archivierte Abgabestände noch Originaldateien oder Gesprächsprosa.
