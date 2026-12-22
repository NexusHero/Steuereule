# Browser test harness

[stack.mjs](stack.mjs) starts a local test stack or attaches to an existing one.
[browser.mjs](browser.mjs) launches Chromium and provides viewport and rendering checks.

## SteuerEule 2.0

Run these commands from the repository root with the workspace dependencies and Playwright Chromium installed.
Use an isolated local database and synthetic accounts. The scripts register users, verify email through the
test database and write tax data. Check `API_ORIGIN`, `WEB_ORIGIN` and `DATABASE_URL` first. All three set
means [ATTACH mode](#stackmjs). Leave them unset to let the harness boot its own local services.

```sh
node --version
node e2e/scenarios/run-all-scenarios.mjs
node e2e/history/return-review.mjs
node e2e/history/five-paths.mjs
FIVE_FOLDER=47 node e2e/history/five-paths.mjs
node e2e/history/cockpit-review.mjs
```

| Run | What to check |
| --- | --- |
| [Scenarios 01–28](../scenarios/run-all-scenarios.mjs) | Without `--group` the runner visits all cases in order. Cases 02 and 03 share a household session. |
| [Bank certificates](../history/return-review.mjs) | The phone layout links an uploaded receipt to the right bank entry. Saved amounts survive a reload in cents. |
| [Five workflows](../history/five-paths.mjs) | Resume an import, review the open questions, export a calendar as PDF and CSV, compare amounts, discard a salary scenario and inspect a reply package. |
| `FIVE_FOLDER=47` | Separate import run. Stop after file 17, reload and select the folder again. Expect 40 recognised originals, three duplicates, two failures, two exclusions and zero pending. |
| [Cockpit](../history/cockpit-review.mjs) | Test the upload entry, Swiss allowance, rent, layout changes, preview, confirmation, undo and navigation to print review. The test supplies synthetic receipt responses and uses the running API for estimates and saves. |

The [CI gate list](../gates.json) includes `history-cockpit-review`. The two other
`history/` scripts above are separate local checks. The cockpit test stops at print review.
For a release comparison, record the downloaded PDFs, field values and rendered pages separately.
Keep browser timings distinct from observed user sessions. See the [2.0 verification record](../../docs/roadmap-2.0.html#verification)
and [independent review procedure](../../docs/testing/unabhaengige-pruefung.md).

## Environment truths

- **Match the CI runtime.** The [workspace setup](../../.github/actions/setup-workspace/action.yml) uses
  Node 26 and `pnpm install --frozen-lockfile`. Record the actual result of `node --version` with each run.
  Runtime differences can affect request cancellation and the browser harness.

- **The container registry can be blocked from this environment.** `docker compose up -d
  postgres` has, in past sessions, hung on an unreachable image pull with no visible error short
  of a timeout. `stack.mjs`'s `startPostgres` tries docker first and falls back to a native
  `postgres`/`initdb`/`pg_ctl` binary (present on GitHub's
  `ubuntu-latest` runner image, and on Debian/Ubuntu locally via the `postgresql` apt package) if
  docker doesn't reach a healthy `pg_isready` within 30s. Both paths produce the identical
  `DATABASE_URL` shape, so nothing downstream needs to know which one ran.

  **Running as root (#264).** `initdb` and `pg_ctl` refuse to run as root (a real Postgres restriction), and
  root-uid sandboxes are exactly where this fallback is needed. When `process.geteuid() === 0`, `stack.mjs`
  chowns the fresh data directory to the unprivileged `postgres` account (the one the `postgresql` package
  creates) and runs `initdb` and `pg_ctl` through `runuser -u postgres -- sh -c ...` (or `su -s /bin/sh postgres -c`
  when `runuser` is missing). Binaries are resolved to absolute paths first, because that account may not have the
  distribution's versioned bin directory on its PATH. A root process with no `postgres` account, or with neither
  `runuser` nor `su`, fails with a message that says what to install or create. The decision and the command
  strings live in `native-postgres.mjs`, unit-tested in `native-postgres.test.mjs` (run by the `static-ratchet`
  gate group). **Not yet observed end to end:** the ticket's acceptance is a real run in a root-uid sandbox with the
  registry blocked, and the unit tests only prove the commands that would run. Treat the fix as unproven until that
  run has happened.

  *History:* the gap was found in Salih's #239 T1 re-run (a root sandbox, docker daemon not startable), worked around
  out of band with a `sudo -u postgres` detour.

  **Refined in Salih's #274 pass (2026-08-05): "the daemon could not be started" was this
  session's own gap, not a permanent one — `dockerd` DOES start as root in this class of sandbox
  (confirmed directly: `nohup dockerd &`, then `docker info` answers). The real, still-open
  blocker is the registry PULL itself, not the daemon: `docker pull`/`docker buildx build` both
  fail with `403 Forbidden` on the very first blob request, and the agent proxy's own status
  endpoint (`curl "$HTTPS_PROXY/__agentproxy/status"`) names the cause precisely —
  `recentRelayFailures` shows `connect_rejected` / `gateway answered 403 to CONNECT (policy denial
  or upstream failure)` against `production.cloudfront.docker.com:443`, Docker Hub's own blob CDN.
  This blocks pulling ANY image, for ANY platform (confirmed trying `linux/arm64` specifically,
  investigating #274's own arm64-portability question for the stakeholder's Mac — blocked before
  either architecture could even be attempted). `/root/.ccr/README.md`'s own "docker build /
  docker run" section covers network access FROM INSIDE a build/container; it does not cover this
  — the base-image pull itself, at the daemon's own registry client, before any container starts.
  Check that status endpoint first in any future session that sees a `docker pull`/`compose up`
  hang or a 403 — it answers in one call what used to take a timeout to even suspect.**

- **`expo export --platform web --clear` — the `--clear` is load-bearing, not defensive.**
  Metro's bundler cache survives between exports; a second `expo export` with a different
  `EXPO_PUBLIC_API_BASE_URL` and no `--clear` can silently ship the STALE baked-in origin. The
  resulting failure mode (every API call goes to the wrong origin) looks exactly like a CORS
  misconfiguration and wastes real debugging time being investigated as one before someone
  remembers the cache. `stack.mjs`'s `startWeb` always passes `--clear`.

- **Playwright Chromium.** The [E2E package](../package.json) uses `playwright-core`.
  Run `pnpm --filter @steuereule/e2e exec playwright-core install chromium` from the repository root.
  On Linux add `--with-deps` if system libraries are missing.
  **CI's own runner starts with nothing cached beyond `actions/cache`'s `~/.cache/ms-playwright`
  entry, so that install step is genuinely load-bearing there — do not read the next line as
  overriding it for CI.** Corrected here (this line was wrong in a way that cost two prior
  sessions a capability they already had): in this agent sandbox specifically, a real,
  already-downloaded Chromium sits at `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` — set that
  env var and `chromium.launch()` starts in ~90ms with **no** `playwright-core install` step
  needed at all (confirmed directly: `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node -e
  "require('playwright-core').chromium.launch({headless:true})..."`, 87ms, Salih's #295-occasion
  return-visit gate, 2026-08-06). A prior version of this bullet said nothing about this
  shortcut, so each new session re-ran (or worse, assumed it needed and couldn't run) the full
  install step against this environment's registry-blocked network before finding the
  preinstalled binary.

- **The rate-limit buckets are never cleared to make a gate pass.** The limiter's rolling window
  (keyed on `lastRequest`, not a quota) is a real REQ-010 control; several scripts already
  document (`visibility-refetch.mjs`, `banner-ds-qa.mjs`) that clearing it was tried once and
  reverted as the exact inversion this project exists to prevent. Any script that shares a CI job
  with others must PACE itself against the bucket, never reset it. Since Ticket 02 the buckets are
  in-memory, not a `RateLimit` table: better-auth's built-in limiter lives in
  `apps/api/src/auth/rate-limit-storage.ts` (key `${ip}|${path}`, window 10s/max 3), and the two
  device limiters live in `@nestjs/throttler` (IP-keyed, window 60s/max 10 each,
  `apps/api/src/rate-limit/rate-limit.ts`). Neither is readable from a separate e2e process, so the
  pacer (`rate-limit.mjs`) mirrors the limiter's window/max in-process and — where a bucket is
  shared with other scripts in the job — waits out a full window before its first spend rather than
  assuming it starts empty. This is a pacing aid, never a weakening: nothing clears the limiter,
  `guardAgainst429` still fails loudly on a real 429, and the acceptance tests still prove the
  limits fire. **Also true, easy to miss:** the `LoginScreen`'s QR column mints a device code on
  every render at the `m`/`l` breakpoints (Decision 3a — no tap required), so an earlier script in
  the same job that renders LoginScreen wide (`breakpoint-layout.mjs`'s own breakpoint sweep, for
  one) has already spent some of the shared device bucket before a device-authorization script gets
  to run — one more reason such a script must run late in its job and pace itself rather than
  assume the bucket starts empty.

## `stack.mjs`

`startStack()` returns `{ apiOrigin, webOrigin, sql, stop }`. Two modes, chosen automatically by
whether `API_ORIGIN`/`WEB_ORIGIN`/`DATABASE_URL` are already set:

- **ATTACH** (CI's normal shape): confirms both origins actually answer (the same `httpReachable`
  probes BOOT runs on what it just started — Musti's #263 review, F1: the two modes must make the
  identical claim about the return value, not "checked" in one and "trusted" in the other), then
  reuses the stack the calling job already booted; `stop()` is a no-op. This is what every
  existing `e2e/*.mjs` script already assumes via `requireEnv(...)` — `stack.mjs` centralises
  that assumption rather than replacing how those scripts work today. Shorter timeout than BOOT's
  own probes (10s, not 30s): nothing is starting in this mode, so a slow answer means a hung
  service, not a cold start — waiting the full 30s would only delay the diagnosis.
- **BOOT** (local dev, or `startStack({ boot: true })` explicitly): stands the whole stack up
  itself — Postgres (docker, native fallback), `prisma migrate deploy`, build + boot the compiled
  API, `expo export --clear`, serve the bundle on a second origin (reusing
  `e2e/cross-origin/static-server.mjs`, not a second copy of it). `stop()` tears down exactly what
  it started, in reverse order, PID/process-scoped only (never a blanket kill — #114's rule).

**Receipt storage (ADR-0123).** The API keeps receipt files, encrypted, in an S3 bucket. BOOT mode starts the
`minio` service of `docker-compose.yml` (`up --wait`, its healthcheck) and creates the bucket with the one-shot
`minio-init`, right after Postgres. Unlike Postgres there is no native fallback (no MinIO on the runner image or in a
distribution package): when docker cannot start it, BOOT mode stops with a message that says what to do instead of
booting an API whose uploads would fail. Without docker, set `RECEIPT_STORAGE_S3_ENDPOINT` (and
`RECEIPT_STORAGE_BUCKET`, `RECEIPT_STORAGE_S3_ACCESS_KEY_ID`, `RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY` where they differ
from the API's development defaults) to a reachable S3 endpoint whose bucket exists; BOOT mode then only checks that the
endpoint answers. `E2E_MINIO_PORT` (9000; the console takes the next port) moves MinIO for a second stack booted side
by side, and the API is given the matching endpoint. The teardown removes the MinIO containers; its named volume goes
with the Postgres teardown's `docker compose down -v`.

**Malware scan (ADR-0124).** Every upload is scanned by ClamAV's clamd and refused while clamd gives no verdict.
BOOT mode starts the `clamav` service of `docker-compose.yml` after the receipt storage and waits (`up --wait`, its
`clamdcheck.sh` healthcheck) until the signatures are loaded, up to a minute. Without docker, set
`MALWARE_SCAN_CLAMD_HOST` (and `MALWARE_SCAN_CLAMD_PORT`) to a running clamd; BOOT mode then starts none.
`E2E_CLAMD_PORT` (3310) moves the published port for a second stack, and the API is given the matching port.

**Ports (#114).** BOOT mode takes its ports from, in order, the `startStack({ apiPort, webPort, apiOrigin,
webOrigin, databaseUrl })` options, the environment variables `E2E_API_PORT` (3301), `E2E_WEB_PORT` (4173) and
`E2E_POSTGRES_PORT` (5432), then the defaults. The origins, the API's `PORT`/`BETTER_AUTH_URL`/CORS values and the
database URL are derived from the resulting ports (`ports.mjs`, unit-tested in `ports.test.mjs`), and the docker
Postgres is published on the same port through `POSTGRES_PORT` in `docker-compose.yml`. Two worktrees that boot at
the same time set different values, e.g. `E2E_API_PORT=3401 E2E_WEB_PORT=4273 E2E_POSTGRES_PORT=5533 node e2e/harness/stack.mjs`.
ATTACH mode never starts anything and is unaffected. The local developer stack (`scripts/local.sh`) has its own
variables, listed in the top-level README.

Run it standalone for a one-command local stack a contributor can click through by hand:

```
node e2e/harness/stack.mjs
```

leaves Postgres/the API/the web bundle running and prints both origins; tear down yourself
afterwards (`docker compose down`, or kill the printed PIDs) — it deliberately does not call its
own `stop()` when run this way, matching `docker-compose.yml`'s detached-by-default local shape.

## `browser.mjs`

`BREAKPOINTS` (the one canonical 375/768/1280 set — every prior script defined its own slightly
different copy; new scripts import this instead), `launchBrowser`/`closeBrowser`,
`newContextAtBreakpoint` (a fresh browser **context**, never a second page — see its own comment
for why that distinction is load-bearing for any two-actor flow), `newReducedMotionContext`,
`sweepBreakpoints`, `guardAgainst429`, `saveNamedScreenshot`, and two new instruments with no
prior committed equivalent — both the same move, applied to two different surfaces: **measure
the effect, not the intent.** A component's props, its CSS class, its `getComputedStyle` report,
even a green unit test, are all statements of what the code *intends* to happen — none of them
is a statement that it *did*. Both instruments below read the thing itself (real animation
frames, a real decoded pixel) instead of trusting an adjacent signal that a broken implementation
can still emit correctly:

- `sampleComputedStyleOverFrames` — proves an animation actually PROGRESSES across real
  `requestAnimationFrame` frames, not just that its final computed style is correct. What would
  have caught the inert-splash-entrance class of bug: a single-sample style read stays green
  whether the animation ran once or never ran at all — the intent (the CSS/animation config) was
  correct, the effect (motion on screen) wasn't.
- `probeColourAtPoint` — reads the actual rendered PIXEL at a page coordinate (a real screenshot
  crop, decoded via this file's own dependency-free PNG reader), not `getComputedStyle`'s report
  of what the stylesheet *says* should be painted. What would have caught the solid-green-eye
  class of bug: a gradient stop that never resolved, or a stuck transition, can leave a
  "correct" computed `fill` (the intent) sitting next to a visibly wrong painted pixel (the
  effect) — `getComputedStyle` would have called that green.

Both were originally exercised by `e2e/device/device-authorization.mjs`'s own `l`-breakpoint
Context A, which used to render the QR column's own owl-entrance animation alongside the real
approve button — a real caller, not a synthetic self-test (Musti's #263 review, F2: an instrument
with no caller is unproven that it's needed at all — the same "generated, correct, and called by
nothing" shape that made the QR-login desktop poll go dead). `probeColourAtPoint` still lives
there today, against the approve button's own known fill (`t.color.funke`) AND a deliberately
wrong coordinate (the page background), calibrated in both directions so a device-pixel-ratio-
shifted or hard-coded-return crop can't pass by reading the same value everywhere.

**`sampleComputedStyleOverFrames`/`newReducedMotionContext` lost that caller for a real reason
(#283/C3, landed in #298): the QR column's owl was dropped entirely** — `AuthGeraete.jsx`'s own DS
reference puts a static brand mark inside the QR pattern instead, no animation at all — so
`device-authorization.mjs`'s `assertOwlEntranceOpacity` had nothing left to calibrate against and
was retired with it (`ede1749`), not weakened. That reopened exactly the F2 gap it had closed: an
instrument with no real caller.

**Repaired, not left orphaned (Musti's #300 review, F10/G1):** `session/return-visit.mjs`'s Row G
is now these two instruments' one real caller, sampling SplashScreen's own independent entrance
animation instead — `expectProgress: true` on a genuine load, `expectProgress: false` under
`newReducedMotionContext`, the identical both-directions shape `assertOwlEntranceOpacity` used.
SplashScreen's entrance was never the hook the QR column borrowed (its own inline `Animated`
values, confirmed directly, not assumed — see `device-authorization.mjs`'s own header for the
correction on that point) and isn't affected by any Login-screen redesign, so this caller is
durable in a way the one it replaces stopped being. An instrument proven on only the "it moved"
half is unproven that it can tell a positive from a negative — Row G proves both, the same
standard the original caller set.

## `rate-limit.mjs`

`fail` and `waitForBucketHeadroom` — the "pace against the bucket, never clear it" discipline every
gate that shares CI's `Browser gates` job must follow (see "The rate-limit buckets are never
cleared..." above). Extracted after Musti's #300 review, G2: `device-authorization.mjs` and
`session/return-visit.mjs` had each grown a byte-identical copy of these functions — not a style
nit, since they encode a REQ-010 control's own policy (bucket window/max, and above all the
never-clear rule), and two copies of a control are two things that can quietly drift apart. Both
scripts migrated onto this one canonical copy in the same change that introduced it — see this
module's own header for why a new file growing a second copy was never what the "Not done in this
pass" note below licensed.

Ticket 13 (PR #362) changed the pacer's substrate: the `readBucketByExactKey`/`readBucketByPrefix`
DB-reads are gone with the `RateLimit` table. `waitForBucketHeadroom(config, label, scriptTag)`
now mirrors the limiter's own rolling-window arithmetic in-process, and — where `config.shared` is
set — waits out a full window before a process's first spend on that bucket, because the shared
in-memory bucket is no longer observable across processes. `scriptTag` still prefixes the wait log
so two self-pacing scripts sharing one CI job stay distinguishable. See the module's own header for
the full account and the `shared`-flag reasoning.

## `flows.mjs`

`FLOW_COPY`, `skipSplash`, `signUpOutOfBand`, `fillOnboardingThroughSummary`, `completeOnboarding`
— the splash-dismiss / out-of-band-sign-up / onboarding-fill sequences every real-stack gate that
drives a fresh account needs, plus the German copy they read. Extracted after Musti's #331 review,
F6: `storage/no-client-persistence.mjs` had grown a near-byte-identical copy of what
`session/return-visit.mjs` already had, the same shape `rate-limit.mjs`'s own header already ruled
against once (Musti's #300 review, G2) — a brand-new script growing a second copy instead of
importing the first was never what the "existing scripts not migrated" note below licensed. Both
scripts import from here as of the same change that introduced it — two real callers on the day it
landed, not a speculative abstraction.

`completeOnboarding` and `fillOnboardingThroughSummary` are two separate exports, not one with a
flag: `no-client-persistence.mjs` needs to stop after the summary screen and before the final save
submit (its own mid-flow storage checkpoint sits exactly there); `return-visit.mjs` only ever needs
to get all the way through. `completeOnboarding` is `fillOnboardingThroughSummary` plus that final
submit — which function a caller calls says where it stops, no parameter threads that through.

## The second factor (`second-factor.mjs`, `step-up.mjs`)

Every account has a second factor (ADR-0117), so every sign-in in a gate answers it. `second-factor.mjs` sets the
authenticator up the way a person does (enable with the password, confirm one code), keeps the secret of each account
this process set up, and computes the code from it (RFC 6238, the same way an authenticator app does).
`submitLoginWithSecondFactor` / `completeSecondFactor` (in `flows.mjs`) and `browserLogin` / `createAccount` (in
`api-account.mjs`) use it; `step-up.mjs` answers the inline step-up of a download, which asks for the code of such an
account. A gate that tests a refusal uses `submitLogin` and stops before the code. No flag switches the rule off, and
none may be added: the server-side guard is the thing under test. From a shell, `node e2e/harness/second-factor.mjs
<secret>` prints the current code.

## Not done in this pass

- `ci.yml`'s own remaining steps are **not** rewired to call `stack.mjs`/`browser.mjs` yet (the
  `Browser gates` job's device-authorization/return-visit steps already attach via `stack.mjs`'s
  ATTACH mode — that part is done; the job's own boot/serve steps above them are still hand-typed
  bash). That is a real, low-risk follow-up (each already-green job's remaining bash steps get
  replaced by one script import, one job at a time, each proven green again before the next),
  deliberately left out of the pass that introduces the module those steps would import —
  rewiring five working CI jobs and introducing the thing they'd import are two different amounts
  of blast radius, and mixing them would make a revert of either one harder than it needs to be.
- `visibility-refetch.mjs`'s own `sql()` is **not** migrated to import the canonical version here
  (the rate-limit pacing above IS now migrated, on `device-authorization.mjs`,
  `session/return-visit.mjs`, `responsive/banner-ds-qa.mjs`, and — as of Ticket 13 —
  `visibility/visibility-refetch.mjs` too; only its `sql()`/`guardAgainst429` local copies remain,
  see `rate-limit.mjs`'s own section). `banner-ds-qa.mjs`'s own
  `guardAgainst429` closed the same way in that same pass: it needed to change anyway (to add the
  rate-limit pacing that #336's investigation found missing), which is exactly the "small,
  separate, easy-to-review diff once a script already needs to change for another reason" this
  note describes — so its local copy was retired in favour of importing `browser.mjs`'s canonical
  one rather than left as a second thing to fix later. What this note does **not** license, and
  never did (Musti's #300 review, G2): a **new** script growing its own copy of something a shared
  module already provides — that is the moment to import or extract, not the moment to note the
  duplication and move on.
