<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/steuereule-logo.svg">
    <img src="images/steuereule-logo-light.svg" width="88" height="88" alt="SteuerEule">
  </picture>
</p>

# SteuerEule

Prepare a German tax return, check the evidence behind each amount and compare the result with your tax assessment. The guided interview, the owl and the **Horizont** cockpit work on the same return. A TypeScript engine calculates the estimate.

<p align="center">
  <a href="https://demo.steuereule.de"><img src="https://img.shields.io/badge/Live_Demo-Google_Cloud_Run-4285F4?style=for-the-badge&logo=googlecloud&logoColor=white" alt="Live Demo on Google Cloud Run" /></a>
  <a href="https://nexushero.github.io/Steuereule/"><img src="https://img.shields.io/badge/Architecture-arc42_Specification-191B12?style=for-the-badge&labelColor=C9F229&color=191B12" alt="arc42 Architecture" /></a>
  <a href="https://github.com/NexusHero/Steuereule/milestone/3"><img src="https://img.shields.io/badge/Milestone-SteuerEule_2.0-191B12?style=for-the-badge&labelColor=C9F229&color=191B12" alt="SteuerEule 2.0 milestone" /></a>
  <a href="https://nexushero.github.io/Steuereule/docs/adr/index.html"><img src="https://img.shields.io/badge/Architecture-Decisions-191B12?style=for-the-badge&labelColor=C9F229&color=191B12" alt="Architecture decisions" /></a>
  <img src="https://img.shields.io/badge/Tariff-~14M_calls%2Fsec-blue?style=for-the-badge" alt="About 14 million tariff calls per second" />
  <img src="https://img.shields.io/badge/Security-AES--256--GCM_Field_Encryption-1F9D55?style=for-the-badge" alt="Security: AES-256-GCM" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/screenshots/desktop-cockpit-dark.png">
    <img src="images/screenshots/desktop-cockpit.png" width="960" alt="Horizont on desktop. The estimated refund is €426–497. The side panel shows income, commute, missing information and a deferred question.">
  </picture>
</p>
<p align="center"><sub>Horizont · 2025 sample return · <a href="images/screenshots/desktop-cockpit.png">Light</a> · <a href="images/screenshots/desktop-cockpit-dark.png">Dark</a></sub></p>

<p align="center">
  <a href="#steuereule-20">SteuerEule 2.0</a> •
  <a href="#-meet-the-owl">Meet the Owl</a> •
  <a href="#-codebase-tour-for-engineers">Codebase Tour</a> •
  <a href="#-engineering-highlights">Engineering Highlights</a> •
  <a href="#-high-throughput-benchmarks">Performance</a> •
  <a href="#-architecture--system-design">Architecture</a> •
  <a href="#-production-sre--reliability">SRE & Security</a> •
  <a href="#-domain-capabilities">Domain Capabilities</a> •
  <a href="#-quickstart">Quickstart</a> •
  <a href="#-license">License</a>
</p>

---

## SteuerEule 2.0

**Why did the estimate change?** In this example the return says 195 days at the office. The calendar says 210. Open *Fahrtage prüfen* to see both sources and preview the difference. Confirm the change and the estimated refund increases by about €56 in this case.

| Review the discrepancy | Preview the effect | Confirm or undo |
|:---:|:---:|:---:|
| <img src="images/screenshots/cockpit.png" width="245" alt="The cockpit asks about the 15-day difference and offers to review or defer it."> | <img src="images/screenshots/cockpit-preview.png" width="245" alt="Selecting 210 days changes the preview from €426–497 to €482–553. The saved return still has 195 days."> | <img src="images/screenshots/cockpit-saved.png" width="245" alt="The confirmed change from 195 to 210 days can be reviewed or undone."> |

*Meine Angaben lesen* takes you from a sentence to its editable values. *Rechenweg* explains the estimate. You can undo the last cockpit edit while that year remains open and no newer save has intervened. Leave the cockpit or change years and the local undo history ends.

| What you want to do | Where to start |
|:---|:---|
| Import a folder of receipts | **Belege → Ordner importieren oder fortsetzen**. Select the same folder after an interruption. Review duplicates and resolve outstanding questions in the interview, chat or through MCP. |
| Check workdays for each person | **Arbeitstage im Kalender erfassen**. Enter days or select dates from a local ICS file. Review totals before applying them and export the list as CSV or PDF. |
| Explain a difference | **Verlauf → Ausdruck mit Steuerberatung vergleichen**. Compare the return, adviser’s figures and assessment locally. Open the source page, inspect the unexplained balance and try different assumptions. |
| Plan the rest of the year | **Jahresvorschau → Monate und Rücklage planen**. Separate actual pay from forecasts, compare a change in working hours or salary and track payments and savings. |
| Answer a tax office request | **Belege → Anfrage vom Finanzamt beantworten**. Review each request and its attachments, approve the exact reply and export a PDF or ZIP for manual delivery. You can record an external dispatch separately. |

[2.0 roadmap and verification](docs/roadmap-2.0.html) · [GitHub milestone](https://github.com/NexusHero/Steuereule/milestone/3) · [Cockpit behaviour](docs/runtime/req-001-cockpit-read.html#cockpit-2-0) · [Filing limits](#filing-and-release-status)

---

## 🦉 Meet the Owl

Open **Eule** for a conversation about the selected year. The interview and the individual forms remain available from the cockpit.

<p align="center">
  <img src="images/screenshots/eule-eroeffnung.png" width="900" alt="The owl opens a new conversation with an analysis of the case: estimated refund 856–986 €, the home-office and commute allowances with their paragraphs as chips, work expenses against the lump sum, and the levers still unused" />
</p>
<p align="center"><sub><b>The owl speaks first.</b> Open a conversation and she analyses your return before you ask. Every euro in the text comes from the deterministic engine, not the language model.</sub></p>

- **She opens the conversation.** With enough on file she analyses the case unasked: where the refund stands, what already counts, where money is still lying around. With gaps she says what she knows and asks for the rest as a round of tappable answers. With nothing on file she offers to start the interview. She only opens again when the case changed ([ADR-0067 §11](docs/adr/0067-owl-projects-conversations-notes-context.html)).
- **Figures from the engine, words from the model.** The estimate, the commute and home-office allowances and the work expenses are computed by [`@steuereule/core`](packages/core/) before the model is asked; they are the only amounts she may name. Every answer is checked without a model, and an opening that names an amount the app did not compute is written again.
- **`/grill-me`.** The Berater-Interview skill asks in rounds, each with tappable answers and her recommendation; the answers become drafts the user approves.
- **Drafts, not writes.** Everything she prepares is a draft with its computed effect on the refund; nothing reaches the return without a click (or Turbo, visible and undoable).
- **Thinking shown.** "Nachgedacht · 38 s · 5 Schritte" opens to the steps she took and what each tool found.
- **Tax years as projects.** Conversations live in their year, side by side, with the household's situation and the year's notes as shared context; nothing that names a person reaches the model.

| Empty chat, case unchanged | `/grill-me`: an interview round | On a phone |
|:---:|:---:|:---:|
| <img src="images/screenshots/eule-leer.png" width="300" alt="An empty conversation: the question “Womit kann die Eule helfen?”, the composer, and quick starts that start with a link to the last analysis" /> | <img src="images/screenshots/eule-grill-me.png" width="300" alt="The Berater-Interview asks four questions in one round (marital status, church tax, replacement benefits, foreign accounts), each with tappable answers and a send button" /> | <img src="images/screenshots/eule-handy.png" width="170" alt="The empty conversation on a phone: the composer and the quick starts, the tab bar below" /> |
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

## 📸 App walkthrough

The five destinations stay in the same order in both themes. **Cockpit**, **Eule**, **Belege**, **Verlauf** and **Profil** sit at the bottom on phones, in a compact rail on tablets and in a labelled sidebar on desktop. The owl uses dark ink on light or lime surfaces and lime on dark surfaces.

| Phone · dark mode | Tablet · light mode | Guided interview |
|:---:|:---:|:---:|
| <img src="images/screenshots/cockpit-dunkel.png" width="200" alt="Dark mode on a phone with the five tabs below the open commute question."> | <img src="images/screenshots/tablet-cockpit.png" width="330" alt="Tablet with a narrow navigation rail, the estimate and a deferred question about commuting."> | <img src="images/screenshots/interview.png" width="200" alt="Interview asking about sources of income in 2025."> |

| Device Management | Passwordless QR Handoff | Guest Mode & Instant Login |
|:---:|:---:|:---:|
| <img src="images/screenshots/profil.png" width="280" alt="Profile: the name, the links to the return details, privacy and security, and the appearance setting (system, always light, always dark)" /> | <img src="images/screenshots/geraetefreigabe.png" width="280" alt="Device approval: the code of the other screen with browser, system, region and time, and the question whether it is on your screen right now" /> | <img src="images/screenshots/login.png" width="280" alt="Login: the owl, the name and a BETA mark on one line, Google as a round symbol, e-mail and password, guest mode" /> |
| *Active session overview with individual remote revoke.* | *Seamless desktop login via mobile camera verification.* | *Zero-friction guest exploration without forced signup.* |

<p align="center">
  <img src="images/screenshots/desktop-entwicklung-dunkel.png" width="900" alt="The development over the years in dark mode on a desktop: four key figures with the picked one outlined in lime, the chart of refunds and back payments without red or green (a back payment is the bar below the baseline, dashed means cut or estimated), the picked year as a tinted band, and the year's detail beside it" />
</p>
<p align="center"><sub><b>Reading tax history.</b> A bar below the baseline shows a payment due. A dashed bar marks a reduction by the tax office or an estimate.</sub></p>

<p align="center">
  <img src="images/screenshots/desktop-selbststaendig.png" width="900" alt="The self-employed overview on a desktop in light mode: the business Übersetzungsbüro Muster with a profit of 60.335,50 € from revenue of 61.523,00 € and expenses of 1.187,50 €, below it the pages Buch, Schnellerfassung and Bank, then Abschluss, Umsatzsteuer, Voranmeldungen, Vorauszahlungen and Verluste, each as a row with its figure" />
</p>
<p align="center"><sub><b>Self-employment.</b> This demo uses sample data. The area appears when its feature switch is enabled.</sub></p>

---

## 🛠 Engineering Highlights

* **Purely Deterministic Calculation Core ([`packages/core`](packages/core/)):**
  Financial calculation logic (§ 32a EStG income tax brackets, solidarity surcharge, child allowances, split-tariff formulas) is encapsulated in an isolated, pure-TypeScript engine completely free of UI, database, or I/O dependencies. [Core tests](packages/core/src/) exercise the calculations and the interview rules.
* **Separation of AI & Calculation ([ADR-0038](docs/adr/0038-calculation-core-and-ai-port.html)):**
  Large language models offer advice, summarize legal paragraphs, and propose interview topics, but have zero write access to calculation state. A user must explicitly accept a suggestion before parameters feed into the deterministic core.
* **Currency and precision.** People enter euros or Swiss francs. On routes using `x-tax-money: minor-v1`, €12.34 travels as `{"cent":1234}` and CHF 12.34 as `{"rappen":1234}`. Converting CHF to EUR requires a separate exchange rate. [ADR-0132](docs/adr/0132-tax-money-units.html) covers MCP, legacy clients and the separate storage rollout.
* **Field-Level Encryption:**
  Fields marked `@encrypted` in the Prisma schema, such as tax identification numbers and amounts, are encrypted server-side with **AES-256-GCM** before they reach PostgreSQL. Receipt files are encrypted with a key per user, so deleting the key destroys the file even in old backups ([ADR-0059](docs/adr/0059-document-keystore-crypto-shredding.html)).
* **Rigorous Architecture Discipline:**
  [Architecture decision records](docs/adr/index.html) explain each decision and its alternatives. The architecture is documented along **arc42** in [`docs/index.html`](docs/index.html), including its known debts.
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

## 🛡 Production SRE & Reliability

* **Cloud-Native Health Probes:** Granular `/v1/health/live` and `/v1/health/ready` endpoints allow container orchestrators (Google Cloud Run / Kubernetes) to differentiate process liveness from downstream database pool readiness.
* **Graceful Termination:** Process lifecycle hooks (`app.enableShutdownHooks()`) capture `SIGTERM` and `SIGINT` signals, ensuring in-flight transactions drain cleanly before container teardown.
* **Adaptive Connection Pooling:** Dynamic pool sizing (`withAdaptiveDatabasePoolUrl`) adjusts connection limits adaptively to the provisioned container CPU quota, preventing database saturation under horizontal autoscale spikes.
* **Least-Privilege Non-Root Containers:** Production Docker images enforce least privilege by switching execution to `USER node` after compilation.
* **Continuous DevSecOps Gates:** Mandatory pull request gates scan for hardcoded secrets (`gitleaks`), static vulnerabilities (`semgrep`), and base-image CVEs (`trivy`).

---

## 🏗 Architecture & System Design

<p align="center">
  <img src="images/architecture-hexagon.svg" width="900" alt="Ports and Adapters: the pure @steuereule/core in the centre, the application services of apps/api around it, driving adapters (web app, AI assistants over MCP, jobs) on the left and driven adapters (PostgreSQL, language models, Stripe, e-mail, PDF) on the right; every dependency points inward" />
</p>

**Ports & Adapters (hexagonal architecture), checked by tools rather than by review.**

The documentation is HTML pages in the app's design under [`docs/`](docs/index.html), published on GitHub Pages at **[https://nexushero.github.io/Steuereule/](https://nexushero.github.io/Steuereule/)**: the architecture with one page per arc42 chapter, the [data model](https://nexushero.github.io/Steuereule/docs/data-model.html), [backend modules from the inside](https://nexushero.github.io/Steuereule/docs/subsystems.html), the [feature walk-through](https://nexushero.github.io/Steuereule/docs/process/building-a-feature.html), the [capacity and cost model](https://nexushero.github.io/Steuereule/docs/sre/capacity-model.html), every ADR and every other document ([ADR-0116](https://nexushero.github.io/Steuereule/docs/adr/0116-documentation-is-html-pages.html)). Because GitHub renders `.html` files in the repository tree as raw source, browse the published site or open `docs/index.html` locally in a browser.

- **Domain core.** [`@steuereule/core`](packages/core/) holds every tax rule as pure TypeScript with no I/O. Its only runtime dependency is the workspace package `@steuereule/tarif` (the tariff, which has none), so a framework import does not even resolve. [`architecture.test.ts`](packages/core/src/architecture.test.ts) pins the allowed import directions between its folders and forbids import cycles between files.
- **Application ring.** The services in `apps/api` depend on the core and on *ports*: an interface plus a DI token, such as `ReceiptRepository` / `RECEIPT_REPOSITORY`, `SingleShotModel`, `PaymentProvider` or `EmailSender`.
- **Adapters.** The database client and each external SDK may be imported only by the files named for it: Prisma in `*.prisma.ts` and `src/prisma/`, LangChain in nine files of `src/ki/` and `src/llm/`, Stripe in `stripe-payment-provider.ts`. [`apps/api/test/architecture.test.ts`](apps/api/test/architecture.test.ts) fails on any other import, and on any new import between feature modules ([ADR-0102](docs/adr/0102-ports-and-adapters-enforced-by-architecture-tests.html)).
- **Why.** The tax rules are tested and fuzzed without a database. Three LLM vendors and a CI fake sit behind one factory. Field encryption sits in the Prisma adapter, so services never see it.

The full write-up is in [Solution strategy, section 4.1](docs/04-solution-strategy.html#41-architecture-style-ports--adapters). It covers the rings, the port inventory, what is enforced and how, the known limits, and a recipe for adding a dependency.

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
└── docs/                # Published architecture site (arc42 chapters, data model, subsystems, SRE, ADRs)
    ├── index.html       # Overview & 12 arc42 chapters (01..12-*.html)
    ├── data-model.html  # Every table of the application database with its encrypted columns (checked per table by data-model-doc.test.ts)
    ├── subsystems.html  # C4 level-3 backend module internals (verified by subsystems-doc.test.ts)
    └── adr/             # Architecture Decision Records (ADRs)
```

---

## ✨ Domain Capabilities

| Domain Area | Technical & Regulatory Implementation |
|:---|:---|
| 🇨🇭 **Cross-Border Workers (CH ⇄ DE)** | Check German and Swiss employment by month and person. Review the *Lohnausweis*, exchange rate, non-return days and family allowances. The Swiss withholding shown on the N-Gre form and the estimated credit are separate values. |
| 👫 **Married Couples & Joint Filing** | Joint assessment (*Zusammenveranlagung*) with income-splitting formula (§ 32a Abs. 5 EStG). Partner B can be entered directly or collaborate via an invitation code with their own account. |
| 👵 **Pension income** | Record pension income for either person and check the printed Anlage R. If only a start year is known, the full start date remains blank. |
| 🏡 **Rental Properties (Annex V)** | Check annual rent or enter monthly rent and the actual number of months per property. Record operating expenses, mortgage interest and depreciation (*AfA*). |
| 📈 **Capital Gains (Annex KAP)** | German and international brokerages, saver's allowance (*Sparer-Pauschbetrag*), split depot accounting, and automatic favorable tax assessment check (*Günstigerprüfung*). |
| 🧾 **Self-Employment** (behind a feature switch, [ADR-0101](docs/adr/0101-self-employed.html)) | Freelancers on cash-basis accounting (EÜR, SKR03): a book of entries, quick capture, the year's result, VAT with advance returns, income-tax prepayments and loss carry-forward, all in the same cockpit. |
| 📊 **Tax History** | The development over the years: refunds and back payments per assessment year in one chart, explained, with six analyses of what changed the tax ([ADR-0098](docs/adr/0098-tax-history-across-the-years.html), [ADR-0126](docs/adr/0126-history-year-analyses.html)). |
| 🚗 **Commuter Allowance & Travel** | Distance deductions (*Entfernungspauschale*) with accurate working-day models; automatic public holiday mapping across German federal states and Swiss cantons. |
| 🏦 **Bank certificates** | Record German tax certificates per owner, link the receipt and combine amounts in cents for the KAP forms. |
| 📄 **Print and correction** | Check the official [PDF forms](apps/api/src/printout/) and keep previously filed versions when correcting an entry. |
| 🔒 **Account privacy** | Field-level encryption, individual session revocation, data export and account deletion. |
| 🎨 **Funke and Horizont** | [Colour and type tokens](packages/tokens/) drive both themes. The horizon highlights an estimated refund. A payment due, a zero balance or a range crossing zero stays neutral. |

### Filing and release status

- **Paper filing.** The [form renderer](apps/api/src/printout/form-renderer.ts) supports tax years 2024 and 2025. For 2022 and 2023 the app provides [line-by-line guidance](apps/api/src/printout/fill-in-lines.ts). An unresolved positive Swiss family allowance needs explicit confirmation of whether gross pay includes it before a new estimate or printout.
- **Electronic services.** [Filing](docs/adr/0127-electronic-filing-through-eric.html), [notice retrieval](docs/adr/0128-electronic-notice-retrieval-through-eric.html) and [prefill](https://github.com/NexusHero/Steuereule/issues/660) await ERiC integration. A downloaded reply or a manually recorded dispatch does not establish receipt by the tax office.
- **Distribution.** The [browser checks](e2e/harness/README.md#steuereule-20) and unsigned native builds cover development. Production, signed apps and over-the-air updates require [separate release evidence](scripts/ci/CRA-RELEASE.md).

---

## 🚀 Quickstart

### Prerequisites
* Docker & Docker Compose
* Node.js 26 to match [CI](.github/actions/setup-workspace/action.yml) and the pnpm 10 version pinned in [`package.json`](package.json)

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
* **Deterministic unit tests** run the [tax engine](packages/core/) without a database.
* **Integration and acceptance tests** run the [API](apps/api/test/) against PostgreSQL, including [money units across HTTP, storage and MCP](apps/api/test/acceptance/tax-money.test.ts).
* **Architecture Tests:** two tests fail the build when a module imports an SDK it may not, when a new dependency between feature modules appears, or when the core gains an import cycle.
* **Contract Verification:** Automated verification that runtime API schemas match generated client DTOs.
* **Browser tests.** [Scenarios 01–28](e2e/scenarios/run-all-scenarios.mjs) cover the tax return through PDF checks. The [2.0 test guide](e2e/harness/README.md#steuereule-20) lists the separate bank, folder, calendar, comparison, planning, letter and cockpit checks.
* **Continuous Security:** Mandatory CI gates running `gitleaks` (secret scanning), `semgrep` (SAST), and `trivy` (container & dependency vulnerability scanner).

---

## 📄 License

This repository is source-available under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**.

* **Personal Use:** Free to inspect, execute, customize, and submit your personal tax returns.
* **Commercial Use:** Commercial exploitation, commercial SaaS hosting, or utilization by commercial tax advisories requires an explicit commercial licensing agreement.
