# Architektur der SteuerEule

Die API übernimmt Autorisierung, Persistenz und Transaktionen. Der Domänenkern bleibt unabhängig von App und API. Die App verwendet den generierten Client. Die Website und das Designsystem teilen Gestaltungsvorgaben.

| Pfad | Paket | Aufgabe |
| --- | --- | --- |
| `apps/api` | `@steuereule/api` | HTTP und Persistenz |
| `apps/mobile-web` | `@steuereule/mobile-web` | Mobile und Web |
| `apps/website` | `@steuereule/website` | Öffentliche Website |
| `packages/api-client` | `@steuereule/api-client` | OpenAPI-Client |
| `packages/core` | `@steuereule/core` | Fachregeln |
| `packages/tarif` | `@steuereule/tarif` | Tarif |
| `packages/tokens` | `@steuereule/tokens` | Gestaltungsvorgaben |
| `packages/ui` | `@steuereule/ui` | Komponenten |
| `e2e` | `@steuereule/e2e` | Systemtests |

## Schichten

```
packages/core -> only packages/tarif
apps/* -> !other apps
packages/core -> !apps/api, !apps/mobile-web
packages/ui -> !apps
screens -> own, shared, public
screens -> !navigation
routing -> !screens, !navigation
lib -> !auth
net -> !auth, !lib
chat, forms, household, documents -> !screens, !navigation
```

Der CI-Befehl `node scripts/ci/engineering.mjs check` vergleicht diese Liste mit den Paketmanifesten und prüft statische Importe, Re-Exporte und literale dynamische Importe im Produktivcode. Die folgende Liste gibt pro Modul nur die genannten Symbole frei. Einzelne Einstiege erhalten das verzögerte Laden der Bildschirme.

Im Rechenkern darf der Assistent die Interviewregeln nutzen. Das Interview bleibt vom Assistenten unabhängig. Der Einstieg `@steuereule/core/interview` bündelt weiterhin die bisherigen Exporte beider Bereiche in `src/interview-api.ts`.

In der App enthält `routing` die Routen, Rücksprünge und gemeinsamen Verträge. Die Navigation stellt dem Interview und der Eule über `EmbeddedMaskContext` die verzögert geladenen Formulare zur Verfügung. Gerätesperre und Push erhalten nur den Anmeldestatus aus der App. Der Netzwerkcode bildet Übertragungsfehler ab, ohne UI oder Sitzungslogik zu laden.

Die CI prüft die relativen Importe der erfassten Quellordner auch auf Dateizyklen. Sie berücksichtigt Typimporte und löst die Varianten für Web, iOS und Android getrennt auf.

Die wiederverwendbaren Komponenten unter `chat`, `forms`, `household` und `documents` werden von den Bildschirmen zusammengesetzt. Jede Gruppe erhält ihre Aktionen über Props oder einen Kontext. Eine Komponente kann so zum Beispiel einen Beleg anzeigen, ohne die konkrete Belegseite zu laden.

In der API liegen die Klassen für Anfragen und Antworten mit der Endung `.dto.ts` neben dem jeweiligen Controller. Die Sitzungslaufzeit und die Behandlung von Sitzungstokens liegen in `session`. Nur die einzeln geprüften Adapter dieses Moduls binden Better Auth ein. Der Versand von E-Mails und die Regionsermittlung sind eigenständige Module. Konto, Anmeldung und Erinnerungen nutzen `mail`. Anmeldung und Geräteverwaltung verwenden `region`. Keines der beiden Module lädt die aufrufenden Funktionen. Der Test `apps/api/test/architecture.test.ts` prüft beide Richtungen.

## Public screen entry points

These named exports form the public interface at the existing paths under
`apps/mobile-web/src/screens`. All other exports stay internal. Preserve direct
imports for lazy loading. The existing screen dependency test separately
checks the exact edges and cycles.

- advisor/CopilotBridgeProvider → useOptionalCopilotBridge
- business/BusinessReceiptUpload → BusinessReceiptUpload
- catalog/CatalogScreen → CatalogScreen, CatalogScreenEntry
- children/ChildrenScreen → ChildrenScreen
- cockpit/CockpitScreen.styles → makeStyles
- cockpit/CockpitTiles → tileRevisitFlag, useCockpitTileFacts
- cockpit/estimateMissing → missingItems
- cross-border/CrossBorderScreen → CrossBorderScreen
- deadlines/DeadlinesBanner → DeadlinesBanner
- device/DeviceListSection → DeviceListSection
- device/deviceContext → formatRequestedAt
- filing-type-comparison/FilingTypeComparisonScreen → FilingTypeComparisonScreen
- history/AssessmentDiffView → AssessmentDiffView
- interview/QuestionScreen → QUESTION_COPY
- interview/clearStepAndFollowUps → clearStepAndFollowUps
- interview/optionIcons → interviewOptionIcon
- legal/LegalLinks → LegalLink, LegalLinks
- lstb/LstbScreen → LstbScreen
- master-data/MasterDataScreen → MasterDataScreen
- master-data/employersStore → useKnownEmployers
- onboarding/format → countDigits, formatTaxId, sanitizeTaxNumberInput
- onboarding/profileMapping → toOnboardingProfile, toPutProfileDto, OnboardingProfile
- onboarding/profileSaveFailure → useProfileSaveFailureMessage
- pension/PensionerScreen → PensionerScreen
- plausibility/useBlockingConflictHaptic → useBlockingConflictHaptic
- printout/GlassFormPreview → GlassFormPreview
- printout/OfficialFormLink → OfficialFormLink
- privacy/styles → makePrivacyStyles
- workdays/WorkdaysScreen → WorkdaysScreen
- LoginScreen → LoginScreen
