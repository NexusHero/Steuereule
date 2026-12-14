# Offene Testfälle für den Lohnsteuerbescheinigungsparser

Stand 14. Dezember 2026, PR #718, nach 1a230a4a. Stryker meldete für die gesamte Datei zunächst 57,42 %, anschließend 59,22 %. Von 1.773 Mutationen erkannten die Tests 1.046 direkt. Vier liefen in einen Timeout, 700 überlebten und 23 wurden von keinem Test erreicht. Die beiden zusammengeführten Funktionen erkannten in beiden Nachprüfungen alle 85 Mutationen ohne Timeout.

## Arbeitsauftrag

1. Nummern und Überschriften mit synthetischen Zeilenpaaren unterscheiden. Für jede Zeile auch einen ähnlich aussehenden Fremdbeleg prüfen.
2. Deutsche Dezimalbeträge, Tausendertrennzeichen, negative Eingaben und OCR-Verwechslungen gegen feste Centwerte und erwartete Ablehnungen testen.
3. Fehlende, mehrdeutige und widersprüchliche Zeilen getrennt prüfen. Für jeden Fall Wert, Herkunft und Prüfgrund vergleichen.
4. Überlebende Änderungen auf funktionale Gleichwertigkeit prüfen und gleichwertige Fälle einzeln begründen. Die bisherigen Tests und Grenzwerte beibehalten.

Abnahme anhand des vollständigen JSON-Berichts. Jede der 23 bislang unerreichten Mutationen braucht eine Abdeckung oder eine begründete Einordnung. Für jede verbleibende überlebende Mutation dokumentieren, welche Eingabe sie unterscheidet oder warum sie äquivalent ist.

## Messung

In einem separaten, sauberen Checkout im Ordner `packages/core` mit installierten Abhängigkeiten ausführen. Stryker instrumentiert Dateien vorübergehend im Arbeitsverzeichnis.

```sh
STRYKER_MUTATE=src/domains/lstb-parser.ts pnpm exec stryker run stryker.diff.config.mjs --concurrency 4
```

Der Bericht steht in `reports/mutation-diff/mutation.json`. Die Tabelle ordnet jede Mutation anhand ihrer Startzeile der vorangehenden Funktionsdeklaration zu. Dazu zählen auch Konstanten zwischen zwei Deklarationen.

| Abschnitt | Überlebt | Nicht erreicht |
| --- | ---: | ---: |
| `rowByNumber` | 99 | 1 |
| `classifyLine` | 94 | 0 |
| `extractTrailingAmount` | 66 | 0 |
| `parseGermanOcrAmount` | 59 | 0 |
| `evaluateLstbExtraction` | 57 | 0 |
| `foldOcr` | 56 | 0 |
| `parseLstbTextDeterministically` | 51 | 5 |
| `extractLstbTaxYear` | 43 | 0 |
| `certificateStatus` | 24 | 0 |
| `lineField` | 22 | 0 |
| `classifySubRows` | 20 | 0 |
| `extractLstbEmployer` | 16 | 2 |
| `rowSegment` | 16 | 0 |
| `normalizeNonNegNum` | 14 | 0 |
| `amountsPrintedIn` | 14 | 0 |
| `isAmountOnlyLine` | 9 | 3 |
| `rowByHeading` | 9 | 3 |
| `capOcrSourcedEmployer` | 6 | 8 |
| `selectLstbRelevantLines` | 6 | 1 |
| `applyLstbTextFallback` | 6 | 0 |
| `groundedIn` | 4 | 0 |
| `isSupportedLstbYear` | 3 | 0 |
| `capOcrSourcedExtraction` | 3 | 0 |
| `yearAfterPeriodLabel` | 2 | 0 |
| `subsidiesField` | 1 | 0 |
| `wageField` | 0 | 0 |
| `socialInsurance` | 0 | 0 |
| `wholeEurosOf` | 0 | 0 |
