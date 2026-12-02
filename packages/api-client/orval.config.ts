// Generates the typed profile client + TanStack Query hooks from the API's own OpenAPI
// document (ADR-0001) — the client is never hand-written. Regenerate after any change
// to apps/api/src/profile/**:
//
//   pnpm --filter @steuereule/api run openapi:spec
//   pnpm --filter @steuereule/api-client run generate
//
// `mock: true` + `mode: 'split'` puts the MSW handlers/faker factories in their own
// `.msw.ts`/`.faker.ts` files (exposed only via the package's `./msw` subpath export) so
// production code importing `@steuereule/api-client` never pulls in msw/faker.
import { defineConfig } from 'orval'

// WEB-28: the mutator throws an ApiError for every status >= 400 (and a NetworkError when the
// request never got an answer), so the generated response types carry only the success variants
// and React Query reports `isError` instead of handing an error body to the screen as data.
const THROW_ON_ERROR = { forceSuccessResponse: true } as const

export default defineConfig({
  profile: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['profile'] } },
    output: {
      target: './src/generated/profile.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
      },
    },
  },
  // REQ-001 (steuereule#91) — same openapi.json, filtered to the cockpit tag, into its
  // own output so the generated file names stay honest about what they contain.
  // REQ-008 — the auth capability probe, so the login screen can ask what this deployment
  // can actually authenticate with before it offers a social button.
  auth: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['auth'] } },
    output: {
      target: './src/generated/auth.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
      },
    },
  },
  // ADR-0101 §20 — the server switches the client needs before any year exists.
  capabilities: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['capabilities'] } },
    output: {
      target: './src/generated/capabilities.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
      },
    },
  },
  cockpit: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['cockpit'] } },
    output: {
      target: './src/generated/cockpit.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `CockpitStandDto`'s optional fields are genuinely absent on most variants (kind fixes
        // which ones are present), so orval's default faker would emit `arrayElement([value,
        // undefined])` and fail under `exactOptionalPropertyTypes: true` (TS2375). `mock.required:
        // true` makes every mocked property always populated — the same override the interview/lstb
        // targets carry; the real TYPE stays optional in cockpit.schemas.ts.
        mock: { required: true },
      },
    },
  },
  // REQ-011 (ADR-0013) — DSGVO export (GET /v1/account/export) + account deletion
  // (DELETE /v1/account). Both controllers share the `account` OpenAPI tag.
  account: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['account'] } },
    output: {
      target: './src/generated/account.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
      },
    },
  },
  // #238 — QR device-authorization. `POST /v1/device/code` today (Robin's task 0); the
  // `device` tag is what task 2's `/v1/device/{pending,approve,token}` will land in too,
  // regenerating this same target rather than adding a new one.
  device: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['device'] } },
    output: {
      target: './src/generated/device.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
      },
    },
  },
  // REQ-015 (#318 task 2) — the Minimal-Gate: GET the re-entry state, POST each answer.
  // Same `interview` OpenAPI tag both endpoints share.
  interview: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['interview'] } },
    output: {
      target: './src/generated/interview.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `StepDto.id` (@ApiPropertyOptional — genuinely absent when kind is "done", not
        // nullable) is the first response schema in this API with a truly optional,
        // non-nullable property. orval's default faker output for that shape is
        // `id: faker.helpers.arrayElement([value, undefined])`, which fails to typecheck
        // under this repo's `exactOptionalPropertyTypes: true` (TS2375 — an *explicit*
        // `undefined` on an optional key is stricter-disallowed than omitting the key).
        // `mock.required: true` (an orval-native override, not a hand-edit of generated
        // output — see @orval/mock's own `MockOptions.required`) makes every mocked property
        // always populated, matching this repo's own convention of never trusting random
        // faker data in a real test anyway (every test here pins its own fixture). The real
        // `StepDto.id` TYPE stays genuinely optional in interview.schemas.ts — only the mock
        // *value* generation changes.
        mock: { required: true },
      },
    },
  },
  // Ticket 10 (Phase 2, Slice 1) — the Beleg-Posteingang (ADR-007/008): GET the inbox,
  // POST an unbound Beleg (metadata, no binary — ADR-036/045 later), POST the Zuordnung
  // tap. Same `belege` OpenAPI tag all three endpoints share.
  belege: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['belege'] } },
    output: {
      target: './src/generated/belege.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `ZuordnungDto`'s optional fields (`steuerjahr`/`vorschlagsJahr`/`herkunft`) are
        // genuinely absent on some variants, so orval's default faker would emit
        // `arrayElement([value, undefined])` and fail under `exactOptionalPropertyTypes: true`
        // (TS2375). `mock.required: true` makes every mocked property always populated —
        // same override the interview/lstb targets carry; the real TYPE stays optional in
        // belege.schemas.ts.
        mock: { required: true },
      },
    },
  },
  // REQ-016 (ticket 08) — the LStB guided mask (ADR-036 Scan-Fallback): GET the re-entry
  // state, PUT one field's honest state (offen/unklar/erfasst). Same `lstb` OpenAPI tag
  // both endpoints share.
  lstb: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['lstb'] } },
    output: {
      target: './src/generated/lstb.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `LstbFeldDto.wert`/`LstbZustandDto`'s optional fields are genuinely absent on
        // some variants, so orval's default faker would emit `arrayElement([value, undefined])`
        // and fail under `exactOptionalPropertyTypes: true` (TS2375). `mock.required: true`
        // makes every mocked property always populated — same override the interview target
        // carries for `StepDto.id`, and the real TYPE stays optional in lstb.schemas.ts.
        mock: { required: true },
      },
    },
  },
  // REQ-021 (ticket 16) — the CH-Lohnausweis guided mask + fold: GET the re-entry state, PUT one
  // CHF field, the Bemerkungen, the optional Vorsorge (3a/KK) and the Wechselkurs. Same
  // `ch-lohnausweis` OpenAPI tag all five endpoints share.
  'ch-lohnausweis': {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['ch-lohnausweis'] } },
    output: {
      target: './src/generated/ch-lohnausweis.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `LohnausweisFeldDto.wert`, `ChPostenDto.ziffer`, `WechselkursDto.belegId` and the
        // `BerechnungsstandDto`'s offen-variant fields are genuinely absent on some responses, so
        // orval's default faker would emit `arrayElement([value, undefined])` and fail under
        // `exactOptionalPropertyTypes: true` (TS2375). `mock.required: true` keeps every mocked
        // property populated — same override the interview/lstb targets carry.
        mock: { required: true },
      },
    },
  },
  // REQ-022 (ticket 10.4) — the Rentner guided mask + fold: GET the re-entry state, PUT the
  // Rentenart choice and PUT one field (jahresbetrag / rentenbeginnJahr / alterBeiRentenbeginn).
  // Same `rente` OpenAPI tag all three endpoints share.
  rente: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['rente'] } },
    output: {
      target: './src/generated/rente.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  'veranlagungsartenvergleich': {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['veranlagungsartenvergleich'] } },
    output: {
      target: './src/generated/veranlagungsartenvergleich.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // REQ-025 (ticket 10.5) — the Kapital guided mask + depot-Einordnung + the § 32d Abs. 6
  // Günstigerprüfung: GET the re-entry state, PUT the Kapitalerträge field, GET the bounded
  // comparison. Same `kapital` OpenAPI tag all three endpoints share.
  kapital: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['kapital'] } },
    output: {
      target: './src/generated/kapital.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // #652 (ADR-0119): the notice on income tax prepayments and the proposal to adjust them.
  vorauszahlungen: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['vorauszahlungen'] } },
    output: {
      target: './src/generated/vorauszahlungen.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  steuerschaetzung: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['steuerschaetzung'] } },
    output: {
      target: './src/generated/steuerschaetzung.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  arbeitsweg: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['arbeitsweg'] } },
    output: {
      target: './src/generated/arbeitsweg.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  bescheid: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['bescheid'] } },
    output: {
      target: './src/generated/bescheid.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // REQ-026 (ticket 10.6) — the Vermietung guided mask + fold (several objects, each an
  // Anlage V): GET the re-entry state, POST a fresh object, PUT one field. Same `vermietung`
  // OpenAPI tag all three endpoints share.
  vermietung: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['vermietung'] } },
    output: {
      target: './src/generated/vermietung.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // `VermietungFeldDto.wert` and the nullable fakten fields (`einnahmen`/`werbungskosten`/
        // `afa` are `| null`, never `undefined` — nullable, not optional) need every mocked
        // property populated — same override the interview/rente targets carry.
        mock: { required: true },
      },
    },
  },
  // ADR-0101 — Selbstständige: profile with the Freiberuf/Gewerbe suggestion, the book (bookings, Storno,
  // quick path, Festschreibung), bank import, assets, closing, VAT, trade tax, losses, the ELSTER fill-in
  // help, the GoBD export, the Verfahrensdokumentation and the E-Bilanz preview. One `selbststaendig` tag.
  selbststaendig: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['selbststaendig'] } },
    output: {
      target: './src/generated/selbststaendig.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        // Nullable fields (`| null`) and optional ones need every mocked property populated, as for vermietung.
        mock: { required: true },
      },
    },
  },
  // REQ-027 (ticket 10.7) — the Fristen-/Verspätungszuschlag-Warnmodus: GET the honest
  // Fristen-Fakt (ADR-0039). Same `fristen` OpenAPI tag the one endpoint carries.
  fristen: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['fristen'] } },
    output: {
      target: './src/generated/fristen.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // REQ-028 (ticket 10.8) — die Jahresübernahme (ADR-021): GET the Kennzeichnungen, POST the
  // copy. Confirming moved to the `bestaetigung` tag (REQ-032).
  uebernahme: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['uebernahme'] } },
    output: {
      target: './src/generated/uebernahme.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // #650 — the Freibetrag of § 39a EStG: GET the suggestion from the year before, PUT/DELETE the recorded application.
  'lohnsteuer-freibetrag': {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['lohnsteuer-freibetrag'] } },
    output: {
      target: './src/generated/lohnsteuer-freibetrag.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // REQ-032 (ADR-0052 §6/§7) — Herkunft und Bestätigung: the overview per Anlage, confirming an
  // Anlage, deciding on a proposal.
  bestaetigung: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['bestaetigung'] } },
    output: {
      target: './src/generated/bestaetigung.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0050 — the paid unlock per tax year (Papierweg, paid on print). The Stripe webhook
  // is excluded from the spec (`@ApiExcludeEndpoint`): Stripe calls it, the app never does.
  freischaltung: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['freischaltung'] } },
    output: {
      target: './src/generated/freischaltung.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0065 — address search on our own server (street → postal code, place, Bundesland).
  adressen: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['adressen'] } },
    output: {
      target: './src/generated/adressen.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0050 — Erklärungs-Stammdaten for the Hauptvordruck ESt 1 A.
  stammdaten: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['stammdaten'] } },
    output: {
      target: './src/generated/stammdaten.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0050 — Formular-Ausdruck: pre-check and checkout (the PDF itself is downloaded with
  // a plain credentialed fetch, like the DSGVO export, not through this client).
  ausdruck: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['ausdruck'] } },
    output: {
      target: './src/generated/ausdruck.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  kinder: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['kinder'] } },
    output: {
      target: './src/generated/kinder.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  haushalt: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['haushalt'] } },
    output: {
      target: './src/generated/haushalt.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  kopplung: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['kopplung'] } },
    output: {
      target: './src/generated/kopplung.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  'eulen-modus': {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['eulen-modus'] } },
    output: {
      target: './src/generated/eulen-modus.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  erinnerungen: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['erinnerungen'] } },
    output: {
      target: './src/generated/erinnerungen.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  assistenten: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['assistenten'] } },
    output: {
      target: './src/generated/assistenten.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0098 — Steuer-Verlauf: GET /v1/verlauf, every year of the account or household with the
  // Bescheid-Abgleich, „Was ansteht“ and the lessons for the masks of the open year.
  verlauf: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['verlauf'] } },
    output: {
      target: './src/generated/verlauf.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
  // ADR-0098 §8 — the Abgabe: POST/DELETE /v1/steuerjahre/{jahr}/abgabe, „Ich habe die Erklärung
  // abgegeben“ freezes the filed version; the cockpit reads the state back as `submission`.
  abgabe: {
    input: { target: '../../apps/api/openapi.json', filters: { tags: ['abgabe'] } },
    output: {
      target: './src/generated/abgabe.ts',
      mode: 'split',
      client: 'react-query',
      httpClient: 'fetch',
      mock: true,
      override: {
        mutator: { path: './src/http-client.ts', name: 'httpClient' },
        fetch: THROW_ON_ERROR,
        mock: { required: true },
      },
    },
  },
})
