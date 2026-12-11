<p align="center">
  <img src="images/steuereule-logo.svg" width="120" height="120" alt="Steuereule Logo — Owl with Glasses" />
</p>

# Steuereule 🦉

<p align="center">
  <b>Advisory over form-filling: The deterministic, privacy-first tax platform for employees, families, and cross-border workers.</b><br>
  Every amount comes from a pure-TypeScript calculation engine, never from a language model. Sensitive fields are encrypted with AES-256-GCM.
</p>

<p align="center">
  <a href="https://demo.steuereule.de"><img src="https://img.shields.io/badge/Live_Demo-Google_Cloud_Run-4285F4?style=for-the-badge&logo=googlecloud&logoColor=white" alt="Live Demo on Google Cloud Run" /></a>
  <a href="https://nexushero.github.io/Steuereule/"><img src="https://img.shields.io/badge/Architecture-arc42_Specification-191B12?style=for-the-badge&labelColor=C9F229&color=191B12" alt="arc42 Architecture" /></a>
  <a href="https://nexushero.github.io/Steuereule/docs/adr/index.html"><img src="https://img.shields.io/badge/Decisions-128_ADRs-191B12?style=for-the-badge&labelColor=C9F229&color=191B12" alt="128 ADRs" /></a>
  <img src="https://img.shields.io/badge/Tests-1%2C100%2B_test_files-1F9D55?style=for-the-badge" alt="More than 1,100 test files" />
  <img src="https://img.shields.io/badge/Tariff-~14M_calls%2Fsec-blue?style=for-the-badge" alt="About 14 million tariff calls per second" />
  <img src="https://img.shields.io/badge/Security-AES--256--GCM_Field_Encryption-1F9D55?style=for-the-badge" alt="Security: AES-256-GCM" />
</p>

<p align="center">
  <img src="images/screenshots/eule-eroeffnung.png" width="900" alt="The owl opens a new conversation with an analysis of the case: estimated refund 856–986 €, the home-office and commute allowances with their paragraphs as chips, work expenses against the lump sum, and the levers still unused" />
</p>
<p align="center"><sub><b>The owl speaks first.</b> Open a conversation and she analyses your return before you ask. Every euro in the text comes from the deterministic engine, not the language model.</sub></p>

<p align="center">
  <a href="#-meet-the-owl">Meet the Owl</a> •
  <a href="#-codebase-tour-for-engineers">Codebase Tour</a> •
  <a href="#-engineering-highlights">Engineering Highlights</a> •
  <a href="#-high-throughput-benchmarks">Performance</a> •
  <a href="#-architecture--system-design">Architecture</a> •
  <a href="#-production-sre--reliability">SRE & Security</a> •
  <a href="#-domain-capabilities">Domain Capabilities</a> •
  <a href="#-quickstart-in-60-seconds">Quickstart</a> •
  <a href="#-license">License</a>
</p>

---

## 🦉 Meet the Owl

The owl is a tax advisor in a chat, built like Claude: the conversation is the main surface, the return stays one click away. She works for the user's money, cites the law, and never writes into the return on her own.

- **She opens the conversation.** With enough on file she analyses the case unasked: where the refund stands, what already counts, where money is still lying around. With gaps she says what she knows and asks for the rest as a round of tappable answers. With nothing on file she offers to start the interview. She only opens again when the case changed ([ADR-0067 §11](docs/adr/0067-owl-projects-conversations-notes-context.html)).
- **Figures from the engine, words from the model.** The estimate, the commute and home-office allowances and the work expenses are computed by [`@steuereule/core`](packages/core/) before the model is asked; they are the only amounts she may name. Every answer is checked without a model, and an opening that names an amount the app did not compute is written again.
- **`/grill-me`.** The Berater-Interview skill asks in rounds, each with tappable answers and her recommendation; the answers become drafts the user approves.
- **Drafts, not writes.** Everything she prepares is a draft with its computed effect on the refund; nothing reaches the return without a click (or Turbo, visible and undoable).
- **Thinking shown.** "Nachgedacht · 38 s · 5 Schritte" opens to the steps she took and what each tool found.
- **Tax years as projects.** Conversations live in their year, side by side, with the household's situation and the year's notes as shared context; nothing that names a person reaches the model.

| Empty chat, case unchanged | `/grill-me`: an interview round | On a phone |
|:---:|:---:|:---:|
| <img src="images/screenshots/eule-leer.png" width="300" alt="An empty conversation: the question \"Womit kann die Eule helfen?\", the composer, and quick starts that start with a link to the last analysis" /> | <img src="images/screenshots/eule-grill-me.png" width="300" alt="The Berater-Interview asks four questions in one round (marital status, church tax, replacement benefits, foreign accounts), each with tappable answers and a send button" /> | <img src="images/screenshots/eule-handy.png" width="170" alt="The empty conversation on a phone: the composer and the quick starts, the tab bar below" /> |
| *Nothing changed since her last analysis: a link to it instead of a new one.* | *A round of questions with tappable answers.* | *Same chat, same rules, at 390 px.* |

---

## 🧭 Codebase Tour for Engineers

*If you are reviewing this repository and only have 3 minutes, inspect these high-signal implementation files:*

| File | Focus Area | Why It Matters |
|:---|:---|:---|
| [`packages/tarif/src/tarif.ts`](packages/tarif/src/tarif.ts) | **Pure Deterministic Math** | Pure TypeScript implementation of the German progressive income tax formula (§ 32a EStG) and splitting tariff. No dependencies, no I/O. One call takes about 70 nanoseconds on a laptop (`pnpm --filter @steuereule/tarif bench`). |
| [`packages/core/src/interview/matrix-fuzzing.test.ts`](packages/core/src/interview/matrix-fuzzing.test.ts) | **Combinatorial Fuzzing & Invariants** | Exhaustively traverses all **144 permutations** of the interview state machine and proves mathematical boundary invariants up to €100M (non-negativity, tariff monotonicity, absence contradiction gates). |
| [`apps/api/src/prisma/encrypted-prisma.provider.ts`](apps/api/src/prisma/encrypted-prisma.provider.ts) | **Field Encryption** | Server-side **AES-256-GCM** encryption of the fields marked `@encrypted`, as a Prisma extension. Old keys stay readable through a list of decryption keys ([ADR-0008](docs/adr/0008-profile-persistence-encryption.html)). |
| [`apps/api/src/health/health.controller.ts`](apps/api/src/health/health.controller.ts) | **SRE Health Probes** | Cloud-native `/v1/health/live` and `/v1/health/ready` probes; readiness checks that the database pool answers. |

---

## ⚡ Product Mission

Traditional tax software presents dense tabular forms without proactive guidance, while commercial tax accountants often reduce their service to mechanical data entry. Meanwhile, many consumer apps market deceptive fixed returns that fail under scrutiny by tax authorities.

**Steuereule changes this with software-driven advisory:**
1. **Intelligent Advisory:** Instead of blank forms, Steuereule conducts an adaptive interview, deriving legal deductions (home office lump sums, commute deductions, childcare, education costs) directly cited with the governing statutory paragraph (§ EStG).
2. **Deterministic Engine vs. AI Hallucination:** All financial computations are executed strictly by a pure, deterministic calculation kernel ([`@steuereule/core`](packages/core/)). AI assists solely in narrative explanation and contextual suggestions; it is strictly prohibited from mutating financial figures ([ADR-0038](docs/adr/0038-calculation-core-and-ai-port.html)).
3. **Transparent Range over Deceptive Promises:** Potential refunds are displayed as an honest, uncommitted range until every relevant legal variable is confirmed ([ADR-0032](docs/adr/0032-nothing-on-screen-promises-what-the-slice-does-not-deliver.html)).
4. **Verifiable Paper Trail:** Outputs are calibrated directly onto official Federal Ministry of Finance (BMF) tax forms down to the millimeter, making every figure auditable by tax professionals.

---

## 📸 Interactive Walkthrough & Preview

| Honest Refund Range Cockpit | 1-Question-per-Screen Interview | Privacy-First Onboarding |
|:---:|:---:|:---:|
| <img src="images/screenshots/cockpit.png" width="280" alt="Cockpit on a phone: the estimated refund as a range in ink on white (about 921 €, range 855–986 €), the recorded income below, then the shortcuts to the masks" /> | <img src="images/screenshots/interview.png" width="280" alt="Interview: where the money came from in 2025, as tappable answers (employed, self-employed, both, pension)" /> | <img src="images/screenshots/onboarding.png" width="280" alt="Onboarding step 1 of 3: first and last name" /> |
| *Transparent refund range, zero ungrounded guarantees.* | *Focused, rapid quiz interface free of tax jargon.* | *Data-parsimonious, field-encrypted, GDPR-compliant.* |

| Device Management | Passwordless QR Handoff | Guest Mode & Instant Login |
|:---:|:---:|:---:|
| <img src="images/screenshots/profil.png" width="280" alt="Profile: the name, the links to the return details, privacy and security, and the appearance setting (system, always light, always dark)" /> | <img src="images/screenshots/geraetefreigabe.png" width="280" alt="Device approval: the code of the other screen with browser, system, region and time, and the question whether it is on your screen right now" /> | <img src="images/screenshots/login.png" width="280" alt="Login: the owl, the name and a BETA mark on one line, Google as a round symbol, e-mail and password, guest mode" /> |
| *Active session overview with individual remote revoke.* | *Seamless desktop login via mobile camera verification.* | *Zero-friction guest exploration without forced signup.* |

**One look at every width, light and dark.** One surface in both modes: white in light mode, graphite in dark mode, with cards and dialogs set off by a fine hairline and lime as the single accent. Beyond the phone the tabs become a rail on the left edge, and the pages start on the rail's content edge.

| Desktop: the rail with the brand | Tablet: the narrow rail | Dark mode |
|:---:|:---:|:---:|
| <img src="images/screenshots/desktop-cockpit.png" width="460" alt="The cockpit in a desktop-wide window: the navigation rail with the owl and the name on the left, the refund range and the shortcuts beside it" /> | <img src="images/screenshots/tablet-entwicklung.png" width="250" alt="The development over the years on a tablet: a narrow icon rail on the left, the picked key figure as a tile outlined in lime, the refund chart in grey steps" /> | <img src="images/screenshots/cockpit-dunkel.png" width="170" alt="The cockpit on a phone in dark mode: one graphite surface, the refund range in light ink, cards set off by a hairline, the lime tab pill" /> |
| *Same tabs, same roles, more room.* | *Icon over label; the screen keeps the width.* | *Follows the system, or fixed in the profile.* |

<p align="center">
  <img src="images/screenshots/desktop-entwicklung-dunkel.png" width="900" alt="The development over the years in dark mode on a desktop: four key figures with the picked one outlined in lime, the chart of refunds and back payments without red or green (a back payment is the bar below the baseline, dashed means cut or estimated), the picked year as a tinted band, and the year's detail beside it" />
</p>
<p align="center"><sub><b>No red, no green for money.</b> A back payment is the bar below the baseline; dashed means cut by the tax office or still an estimate.</sub></p>

<p align="center">
  <img src="images/screenshots/desktop-selbststaendig.png" width="900" alt="The self-employed overview on a desktop in light mode: the business Übersetzungsbüro Muster with a profit of 60.335,50 € from revenue of 61.523,00 € and expenses of 1.187,50 €, below it the pages Buch, Schnellerfassung and Bank, then Abschluss, Umsatzsteuer, Voranmeldungen, Vorauszahlungen and Verluste, each as a row with its figure" />
</p>
<p align="center"><sub><b>Self-employed, in the same cockpit.</b> Profit first, then the pages grouped by what they are for. Invented demo data; the area is behind a feature switch.</sub></p>

---

## 🛠️ Engineering Highlights

* **Purely Deterministic Calculation Core ([`packages/core`](packages/core/)):**
  Financial calculation logic (§ 32a EStG income tax brackets, solidarity surcharge, child allowances, split-tariff formulas) is encapsulated in an isolated, pure-TypeScript engine completely free of UI, database, or I/O dependencies. 214 test files with 3,604 tests check it against statutory values (count as of 2026-12-11).
* **Separation of AI & Calculation ([ADR-0038](docs/adr/0038-calculation-core-and-ai-port.html)):**
  Large language models offer advice, summarize legal paragraphs, and propose interview topics, but have zero write access to calculation state. A user must explicitly accept a suggestion before parameters feed into the deterministic core.
* **Field-Level Encryption:**
  Fields marked `@encrypted` in the Prisma schema, such as tax identification numbers and amounts, are encrypted server-side with **AES-256-GCM** before they reach PostgreSQL. Receipt files are encrypted with a key per user, so deleting the key destroys the file even in old backups ([ADR-0059](docs/adr/0059-document-keystore-crypto-shredding.html)).
* **Rigorous Architecture Discipline:**
  **128 Architecture Decision Records ([docs/adr/](docs/adr/))** record decisions with their alternatives. The architecture is documented along **arc42** in [`docs/index.html`](docs/index.html), including its known debts.
* **Contract-First API Design:**
  The REST API (NestJS + Fastify) generates an OpenAPI specification that compiles into end-to-end typed TypeScript SDKs via Orval, guaranteeing compile-time type safety across frontend and backend boundaries.
* **Automated Hardened CI/CD ([`.github/workflows/`](.github/workflows)):**
  Separate pipelines, each with its own entry in the Actions sidebar: `Quality` (quality.yml), `Security` (security.yml), `Build & E2E` (ci.yml), `Load` (load.yml, many-user load test: small on every PR, full size nightly) and `AI eval (nightly)` (ai-eval-nightly.yml). Together they enforce synthetic linting (`oxlint`), strict TypeScript checking, security vulnerability scanning (`trivy`, `semgrep`, `gitleaks`), Docker Compose deployment validation, and Playwright end-to-end browser testing. Infrastructure is managed via OpenTofu for deployment to **Google Cloud Run** ([`infra/gcp`](infra/gcp/)).

---

## ⚡ High-Throughput Benchmarks

The tariff functions have a Vitest benchmark (`pnpm --filter @steuereule/tarif bench`). It runs locally, not in CI. One run on a developer laptop, with the local stack running alongside (2026-12-11):

```text
 ✓ src/tarif.bench.ts (4)
   ✓ Tarif & Tax Engine Throughput Benchmark
     · incomeTax (§ 32a EStG Grundtarif single)      13,751,106 ops/sec  (mean: 0.073 µs)
     · splittingTariff (§ 32a Abs. 5 married)          9,026,745 ops/sec  (mean: 0.111 µs)
     · solidaritaetszuschlag (Surcharge)              32,966,802 ops/sec  (mean: 0.030 µs)
     · full calculation loop (100 income tiers)          162,781 loops/sec (>16.2M evaluations/sec)
```

* **Scale-to-Zero Cloud Run Friendly:** Instant cold-start and sub-microsecond latency permit running under minimal CPU resource quotas.

---

## 🛡️ Production SRE & Reliability

* **Cloud-Native Health Probes:** Granular `/v1/health/live` and `/v1/health/ready` endpoints allow container orchestrators (Google Cloud Run / Kubernetes) to differentiate process liveness from downstream database pool readiness.
* **Graceful Termination:** Process lifecycle hooks (`app.enableShutdownHooks()`) capture `SIGTERM` and `SIGINT` signals, ensuring in-flight transactions drain cleanly before container teardown.
* **Adaptive Connection Pooling:** Dynamic pool sizing (`withAdaptiveDatabasePoolUrl`) adjusts connection limits adaptively to the provisioned container CPU quota, preventing database saturation under horizontal autoscale spikes.
* **Least-Privilege Non-Root Containers:** Production Docker images enforce least privilege by switching execution to `USER node` after compilation.
* **Continuous DevSecOps Gates:** Mandatory pull request gates scan for hardcoded secrets (`gitleaks`), static vulnerabilities (`semgrep`), and base-image CVEs (`trivy`).

---

## 🏗️ Architecture & System Design

<p align="center">
  <img src="images/architecture-hexagon.svg" width="900" alt="Ports and Adapters: the pure @steuereule/core in the centre, the application services of apps/api around it, driving adapters (web app, AI assistants over MCP, jobs) on the left and driven adapters (PostgreSQL, language models, Stripe, e-mail, PDF) on the right; every dependency points inward" />
</p>

**Ports & Adapters (hexagonal architecture), checked by tools rather than by review.**

The documentation is HTML pages in the app's design under [`docs/`](docs/index.html), published on GitHub Pages at **[https://nexushero.github.io/Steuereule/](https://nexushero.github.io/Steuereule/)**: the architecture with one page per arc42 chapter, the [data model](https://nexushero.github.io/Steuereule/docs/data-model.html), [backend modules from the inside](https://nexushero.github.io/Steuereule/docs/subsystems.html), the [feature walk-through](https://nexushero.github.io/Steuereule/docs/process/building-a-feature.html), the [capacity and cost model](https://nexushero.github.io/Steuereule/docs/sre/capacity-model.html), every ADR and every other document ([ADR-0116](https://nexushero.github.io/Steuereule/docs/adr/0116-documentation-is-html-pages.html)). Because GitHub renders `.html` files in the repository tree as raw source, browse the published site or open `docs/index.html` locally in a browser.

- **Domain core.** [`@steuereule/core`](packages/core/) holds every tax rule as pure TypeScript with no I/O. Its only runtime dependency is the workspace package `@steuereule/tarif` (the tariff, which has none), so a framework import does not even resolve. [`architecture.test.ts`](packages/core/src/architecture.test.ts) pins the allowed import directions between its folders and forbids import cycles between files.
- **Application ring.** The services in `apps/api` depend on the core and on *ports*: an interface plus a DI token, such as `ReceiptRepository` / `RECEIPT_REPOSITORY`, `SingleShotModel`, `PaymentProvider` or `EmailSender`.
- **Adapters.** The database client and each external SDK may be imported only by the files named for it: Prisma in `*.prisma.ts` and `src/prisma/`, LangChain in nine files of `src/ki/` and `src/llm/`, Stripe in `stripe-payment-provider.ts`. [`apps/api/test/architecture.test.ts`](apps/api/test/architecture.test.ts) fails on any other import, and on any new import between feature modules ([ADR-0102](docs/adr/0102-ports-and-adapters-enforced-by-architecture-tests.html)).
- **Why.** The tax rules are tested and fuzzed without a database. Three LLM vendors and a CI fake sit behind one factory. Field encryption sits in the Prisma adapter, so services never see it.

The full write-up is in [`docs/index.html` §4.1](docs/index.html#41-architecture-style-ports--adapters). It covers the rings, the port inventory, what is enforced and how, the known limits, and a recipe for adding a dependency.

Steuereule is structured as a modular TypeScript monorepo powered by `pnpm` and `Turborepo`:

```text
├── apps/
│   ├── mobile-web       # React Native Web + Expo (TanStack Query, i18n, Funke UI)
│   ├── website          # Public website
│   └── api              # NestJS + Fastify REST API (/v1/*), Prisma ORM on PostgreSQL
├── packages/
│   ├── core             # Pure, deterministic German tax calculation engine (§ 32a EStG):
│   │   ├── math/        # Tax parameters per year; re-exports the tariff of packages/tarif
│   │   ├── engine/      # Assessment orchestrators & optimal filing comparison
│   │   ├── domains/     # Regulatory verticals (cross-border, rental, capital, pension)
│   │   ├── interview/   # Combinatorial state machine & dynamic quiz guidance
│   │   └── common/      # Tax ID validators, PII masking, workday calendar
│   ├── tarif            # Income tax tariff (§ 32a EStG), solidarity surcharge, church tax; no dependencies
│   ├── ui               # "Funke" design system components: white or graphite surface, hairlines, lime as the one accent
│   ├── tokens           # Style Dictionary tokens (colors, typography, geometry)
│   └── api-client       # Generated type-safe client SDK (OpenAPI via Orval)
├── e2e/                 # Playwright (Chromium) scenarios against the containerized stack
├── infra/               # OpenTofu infrastructure definitions (Google Cloud Run, Cloud SQL)
└── docs/                # Published architecture site (arc42 chapters, data model, subsystems, SRE, 128 ADRs)
    ├── index.html       # Overview & 12 arc42 chapters (01..12-*.html)
    ├── data-model.html  # Every table of the application database with its encrypted columns (checked per table by data-model-doc.test.ts)
    ├── subsystems.html  # C4 level-3 backend module internals (verified by subsystems-doc.test.ts)
    └── adr/             # 128 Architecture Decision Records (ADRs)
```

---

## ✨ Domain Capabilities

| Domain Area | Technical & Regulatory Implementation |
|:---|:---|
| 🇨🇭 **Cross-Border Workers (CH ⇄ DE)** | Swiss salary certificate (*Lohnausweis*), custom currency exchange rate tracking, non-return days (*Nichtrückkehrtage*), Annex N-Gre, AHV/ALV pension matching, and child allowance difference matching (*Differenzkindergeld*). |
| 👫 **Married Couples & Joint Filing** | Joint assessment (*Zusammenveranlagung*) with income-splitting formula (§ 32a Abs. 5 EStG). Partner B can be entered directly or collaborate via an invitation code with their own account. |
| 🏡 **Rental Properties (Annex V)** | Multi-unit properties, cost apportionments (*Umlagen*), mortgage interest deductions (*Schuldzinsen*), ongoing operating expenses, and straight-line depreciation (*AfA*). |
| 📈 **Capital Gains (Annex KAP)** | German and international brokerages, saver's allowance (*Sparer-Pauschbetrag*), split depot accounting, and automatic favorable tax assessment check (*Günstigerprüfung*). |
| 🧾 **Self-Employment** (behind a feature switch, [ADR-0101](docs/adr/0101-self-employed.html)) | Freelancers on cash-basis accounting (EÜR, SKR03): a book of entries, quick capture, the year's result, VAT with advance returns, income-tax prepayments and loss carry-forward, all in the same cockpit. |
| 📊 **Tax History** | The development over the years: refunds and back payments per assessment year in one chart, explained, with six analyses of what changed the tax ([ADR-0098](docs/adr/0098-tax-history-across-the-years.html), [ADR-0126](docs/adr/0126-history-year-analyses.html)). |
| 🚗 **Commuter Allowance & Travel** | Distance deductions (*Entfernungspauschale*) with accurate working-day models; automatic public holiday mapping across German federal states and Swiss cantons. |
| 📄 **Official PDF Form Calibration** | ESt 1 A, Annexes N, N-Gre, Child (*Kind*), KAP, V, and Vorsorgeaufwand rendered onto official BMF templates with sub-millimeter coordinate calibration verified in CI. |
| 🔒 **Enterprise-Grade Privacy** | Field-level AES-256-GCM encryption, granular session revocation, zero tracking scripts, full GDPR Article 15/17/20 data export and deletion workflows. |
| 🎨 **"Funke" design system** | One surface per mode (white, or graphite in dark mode) with fine hairlines instead of boxes, lime as the single accent, no red or green for money; the colours live in one token manifest in [`packages/tokens`](packages/tokens/). One decision per screen. |

> [!NOTE]
> **Not built yet.** Electronic filing through ELSTER/ERiC: the port and the switch exist, the adapter does not ([ADR-0127](docs/adr/0127-electronic-filing-through-eric.html), [ADR-0128](docs/adr/0128-electronic-notice-retrieval-through-eric.html)); the output today is the printout on official forms. Native iOS and Android apps are decided ([ADR-0122](docs/adr/0122-native-apps.html)), not released; the web app is what runs today.

---

## 🚀 Quickstart in 60 Seconds

### Prerequisites
* Docker & Docker Compose
* Node.js `>= 22` and `pnpm` 10 for working in the workspace

### Running the Full Local Stack
```bash
# Clone the repository
git clone https://github.com/NexusHero/Steuereule.git
cd Steuereule

# Spin up all containerized services (Postgres, Redis, Mailpit, NestJS API, Web UI)
scripts/local.sh

# Or start in hot-reload development mode
scripts/local.sh dev
```

### Local Endpoints
Every port can be moved, so two checkouts run side by side: `API_PORT` (3000), `WEB_PORT` (8080), `DEV_WEB_PORT`
(8081, `dev` mode), `MAILPIT_PORT` (8025) and `POSTGRES_PORT` (5432). Export them or put them in `.env`;
`scripts/local.sh` and docker-compose read the same names. The SMTP port 1025 is fixed.

* **Web Application:** [http://localhost:8080](http://localhost:8080) (or `8081` in dev mode)
* **REST API:** `http://localhost:3000/v1`, Swagger UI at [http://localhost:3000/docs](http://localhost:3000/docs)
* **Mailpit (Local Email Sandbox):** [http://localhost:8025](http://localhost:8025) (catches verification emails locally; zero external network egress). The API delivers to it over SMTP with implicit TLS only (`smtps://…:1025`), verifying a certificate from a local CA that `scripts/mail-tls.sh` generates into `.local/mail-tls` (needs `openssl`; `scripts/local.sh` runs it, the files are never committed). The web UI on 8025 stays plain HTTP and listens on loopback only.
* **Redis:** `localhost:6379`, used by default in both modes (shared answer runs and rate limits, as in production). `REDIS_URL=` (empty) switches the API back to in-process.

> [!NOTE]
> **Apple Silicon (arm64) Native:** All container images, PostgreSQL instances, Prisma migrations, and headless Chromium PDF engines run natively on Apple Silicon.

---

## 🏆 Quality Assurance & Testing

The codebase enforces a multi-tiered testing and verification pipeline:

* **Exhaustive State-Machine Fuzzing ([`matrix-fuzzing.test.ts`](packages/core/src/interview/matrix-fuzzing.test.ts)):**
  Traverses all **144 combinatorial gate variations** across user employment, cross-border status, children, and marital configurations. Validates mathematical invariants up to €100,000,000 without numeric exceptions.
* **Deterministic Unit Tests:** 214 test files with 3,604 tests in `@steuereule/core`, none of which needs a database (as of 2026-12-11).
* **Integration Tests:** 82 integration and acceptance test files in `@steuereule/api` run against a real PostgreSQL in CI.
* **Architecture Tests:** two tests fail the build when a module imports an SDK it may not, when a new dependency between feature modules appears, or when the core gains an import cycle.
* **Contract Verification:** Automated verification that runtime API schemas match generated client DTOs.
* **End-to-End Gates:** Playwright browser automation simulating end-to-end user journeys (guest mode, multi-step interview, tax calculations, PDF export validation).
* **Continuous Security:** Mandatory CI gates running `gitleaks` (secret scanning), `semgrep` (SAST), and `trivy` (container & dependency vulnerability scanner).

---

## 📄 License

This repository is source-available under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**.

* **Personal Use:** Free to inspect, execute, customize, and submit your personal tax returns.
* **Commercial Use:** Commercial exploitation, commercial SaaS hosting, or utilization by commercial tax advisories requires an explicit commercial licensing agreement.
