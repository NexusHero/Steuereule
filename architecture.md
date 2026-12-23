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
```

Der CI-Befehl `node scripts/ci/engineering.mjs check` vergleicht diese Liste mit den Paketmanifesten und prüft statische Importe, Re-Exporte und literale dynamische Importe im Produktivcode. Die folgende Liste gibt pro Modul nur die genannten Symbole frei. Einzelne Einstiege erhalten das verzögerte Laden der Bildschirme.

In der App enthält `routing` die Routen, Rücksprünge und gemeinsamen Verträge. Die Navigation stellt dem Interview und der Eule über `EmbeddedMaskContext` die verzögert geladenen Formulare zur Verfügung. Gerätesperre und Push erhalten nur den Anmeldestatus aus der App. Der Netzwerkcode bildet Übertragungsfehler ab, ohne UI oder Sitzungslogik zu laden.

Die CI prüft die relativen Importe der erfassten Quellordner auch auf Dateizyklen. Sie berücksichtigt Typimporte und löst die Varianten für Web, iOS und Android getrennt auf.

## Public screen entry points

These named exports form the public interface at the existing paths under
`apps/mobile-web/src/screens`. All other exports stay internal. Preserve direct
imports for lazy loading. The existing screen dependency test separately
checks the exact edges and cycles.

- advisor/AdvisorChatPanel.styles → makeStyles
- advisor/CopilotBridgeProvider → useOptionalCopilotBridge
- advisor/chat/BookingDraftCard → BookingDraftCard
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
