// One call brings the whole stack up — Postgres, migrations, the built API, the exported web
// bundle served on a second origin — and returns `{ apiOrigin, webOrigin, sql, stop() }`.
//
// WHY THIS FILE EXISTS (Salih's platform-engineer mandate, see .claude/agents/salih.md): the
// recipe for standing this stack up exists TODAY only as YAML in `.github/workflows/ci.yml`'s
// `cross-origin-smoke`/`integration`/`smoke` jobs — eleven-plus `run:` steps of bash, duplicated
// with small variations across three jobs, that nothing in this repo can `import`. Every local
// reproduction of "what does CI actually do" has been re-typed from scratch by hand, and thrown
// away afterwards. This module is that recipe, committed once, importable by any script —
// including CI's own steps, which can shrink to calling this instead of re-deriving it (not
// done in this pass — see the README's "Not done in this pass" section for why).
//
// TWO MODES, chosen automatically:
//
//   ATTACH mode (the default in CI): if API_ORIGIN/WEB_ORIGIN/DATABASE_URL are already set —
//   exactly the shape `cross-origin-smoke`'s own `env:` block provides — this module does NOT
//   start a second stack next to the one CI already booted. It attaches: confirms both origins
//   actually answer (the identical `httpReachable` probes BOOT mode runs on what it just
//   started — Musti's #263 review, F1: a function returning the same `{ apiOrigin, webOrigin }`
//   shape from two modes must make the same claim about it in both, or a dead ATTACH origin
//   surfaces as a confusing failure several assertions later instead of here, at the one place
//   that actually knows), then returns those origins, a `sql()` bound to DATABASE_URL, and a
//   no-op `stop()` (CI's own job teardown owns the processes this mode never started). This is
//   what every gate script in `e2e/` already assumes implicitly via `requireEnv('WEB_ORIGIN')`;
//   `startStack()` centralises that assumption instead of each script re-deriving it, and is a
//   safe drop-in for any of them.
//
//   BOOT mode (local dev, or `{ boot: true }` explicitly): when those three env vars are absent,
//   this module stands the entire stack up itself — Postgres (docker compose, falling back to a
//   native `postgres`/`initdb` binary if the container registry is unreachable, see below),
//   `prisma migrate deploy`, build + boot the compiled API, `expo export --platform web --clear`,
//   and serve the export on a second origin via `e2e/cross-origin/static-server.mjs`'s already-
//   committed static server (reused, not duplicated). `stop()` tears down exactly what this call
//   started, in reverse order, PID-scoped (never a blanket process kill — #114's own rule).
//
// THE NATIVE-POSTGRES FALLBACK, why it exists: this environment's outbound network sits behind a
// proxy that has, in past sessions, blocked the Docker Hub registry outright — `docker compose up
// postgres` then hangs on an image pull that will never complete. A contributor with no visible
// Postgres and no visible error is the worst failure shape for a "one-command local stack" whose
// whole point is being usable without asking Salih first. The fallback: if `docker compose up -d
// postgres` doesn't reach a healthy `pg_isready` within FALLBACK_TIMEOUT_MS, this module looks for
// a `postgres`/`initdb` binary already on PATH (Debian/Ubuntu's `postgresql` apt package, already
// present on GitHub's `ubuntu-latest` runner image per its `runner-images` catalogue — the same
// fact `visibility-refetch.mjs`'s header comment already leans on for `psql`) and, if found,
// initialises a throwaway data directory under the OS temp dir and starts a native `postgres`
// process on the same port instead. Both paths converge on the identical `DATABASE_URL` shape, so
// nothing downstream (migrations, the API, this module's own `sql()`) needs to know which one ran.
//
// As root the fallback drops to the unprivileged `postgres` account for initdb/pg_ctl (#264, see
// native-postgres.mjs and README.md). The command construction is unit-tested; a full run in a root-uid
// sandbox with a blocked registry has not been observed yet.
//
// THE RECEIPT OBJECT STORAGE (ADR-0123): the API stores encrypted receipt files in an S3 bucket, so BOOT mode starts
// the `minio` service of docker-compose.yml next to Postgres and creates the bucket with its one-shot `minio-init`.
// There is no native fallback: unlike Postgres, MinIO is not on the runner image or in a distribution package. When
// docker cannot start it, BOOT mode stops with a message instead of booting an API whose uploads would fail. A caller
// without docker sets RECEIPT_STORAGE_S3_ENDPOINT (with RECEIPT_STORAGE_BUCKET and the RECEIPT_STORAGE_S3_* login, if
// they differ from the API's development defaults) to a reachable S3 endpoint whose bucket exists; BOOT mode then
// checks that the endpoint answers and starts no MinIO of its own.
//
// THE MALWARE SCAN (ADR-0124): every upload is scanned by ClamAV's clamd, and refused while clamd gives no verdict.
// BOOT mode starts the `clamav` service of docker-compose.yml and waits until its signatures are loaded. A caller
// without docker points MALWARE_SCAN_CLAMD_HOST (and MALWARE_SCAN_CLAMD_PORT) at a running clamd instead.
import { execSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startStaticServer } from '../cross-origin/static-server.mjs'
import { nativePostgresCommands, planPrivilege } from './native-postgres.mjs'
import { resolveBootConfig } from './ports.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

const DEFAULTS = {
  postgresHealthTimeoutMs: 30_000,
  // An image pull plus MinIO's start; `docker compose up --wait` returns as soon as the healthcheck passes.
  objectStorageStartTimeoutMs: 180_000,
  objectStorageReachableTimeoutMs: 10_000,
  // An image pull plus loading the signature database, which takes up to a minute.
  malwareScannerStartTimeoutMs: 300_000,
}

const COMPOSE = 'docker compose -f docker-compose.yml -f docker-compose.e2e.yml'
// The API's development default endpoint is http://localhost:9000; E2E_MINIO_PORT moves the published port for a
// second stack booted side by side (#114), and the API is then told the endpoint explicitly.
const DEFAULT_MINIO_PORT = 9000
// The API's default clamd port on 127.0.0.1 (apps/api/src/malware-scan/malware-scan-config.ts); E2E_CLAMD_PORT moves it.
const DEFAULT_CLAMD_PORT = 3310

/**
 * Runs a shell command, streaming nothing (captured), throwing with both stdout and stderr on a
 * non-zero exit — every boot-mode step below uses this rather than a bare `execSync` so a
 * failure names exactly which step and what the tool actually printed, instead of a bare
 * "Command failed" a reader has to go re-run by hand to diagnose.
 */
function run(command, options = {}) {
  try {
    return execSync(command, { cwd: REPO_ROOT, stdio: 'pipe', encoding: 'utf8', ...options })
  } catch (error) {
    const stdout = error.stdout?.toString?.() ?? ''
    const stderr = error.stderr?.toString?.() ?? ''
    throw new Error(`stack.mjs: \`${command}\` failed.\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`, { cause: error })
  }
}

/** Polls a boolean check until it passes or `timeoutMs` elapses — event-driven arithmetic, never
 *  a fixed sleep (ADR-0004, the same convention every `ci.yml` "poll, no sleep" step follows). */
async function waitUntil(check, { timeoutMs = 30_000, intervalMs = 500, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(intervalMs)
  }
  throw new Error(`stack.mjs: timed out after ${timeoutMs}ms waiting for ${label}.`)
}

async function httpReachable(url) {
  try {
    const response = await fetch(url)
    return response.status < 500
  } catch {
    return false
  }
}

/**
 * A minimal, dependency-free Postgres SQL runner via `psql` — the same technique
 * `visibility-refetch.mjs` already hand-rolls, lifted here as the ONE canonical version. Existing
 * scripts are not migrated to import this in this pass (see this file's header comment on why
 * duplication stands for now); new scripts should call this instead of re-deriving it.
 */
export function makeSql(databaseUrl) {
  const url = new URL(databaseUrl)
  const host = url.hostname
  const port = url.port || '5432'
  const user = decodeURIComponent(url.username)
  const password = decodeURIComponent(url.password)
  const database = url.pathname.slice(1)
  return function sql(query) {
    return execSync(`psql -h ${host} -p ${port} -U ${user} -d ${database} -t -A -c "${query.replace(/"/g, '\\"')}"`, {
      encoding: 'utf8',
      env: { ...process.env, PGPASSWORD: password },
    }).trim()
  }
}

/** True when anything answers HTTP at the URL: an S3 endpoint answers an anonymous GET with 403 or 400, not 2xx. */
async function httpAnswers(url) {
  try {
    await fetch(url)
    return true
  } catch {
    return false
  }
}

async function pgIsReady(databaseUrl) {
  const url = new URL(databaseUrl)
  try {
    execSync(`pg_isready -h ${url.hostname} -p ${url.port || '5432'} -U ${decodeURIComponent(url.username)}`, { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

/** BOOT MODE step 1 — Postgres, docker first, native fallback second. Returns a teardown fn. */
async function startPostgres(databaseUrl) {
  // docker-compose.yml publishes `${POSTGRES_PORT:-5432}`; the database URL's port is the one source of truth (#114).
  const composeEnv = { ...process.env, POSTGRES_PORT: new URL(databaseUrl).port || '5432' }
  try {
    run(`${COMPOSE} up -d postgres`, { env: composeEnv })
    await waitUntil(() => pgIsReady(databaseUrl), { timeoutMs: DEFAULTS.postgresHealthTimeoutMs, label: 'docker-compose postgres to become ready' })
    console.log('[stack] Postgres up via docker compose.')
    return async () => run(`${COMPOSE} down -v`, { env: composeEnv })
  } catch (dockerError) {
    console.warn(`[stack] docker compose postgres did not become healthy within ${DEFAULTS.postgresHealthTimeoutMs}ms — ` +
      `falling back to a native postgres binary (see this file's header comment). Docker error: ${dockerError.message}`)
  }

  if (!commandExists('initdb') || !commandExists('postgres') || !commandExists('pg_ctl')) {
    throw new Error(
      'stack.mjs: docker compose postgres failed and no native postgres/initdb/pg_ctl binaries are on PATH — ' +
        'cannot start Postgres by either mechanism. Install the `postgresql` package, or fix docker/the registry proxy.',
    )
  }

  const url = new URL(databaseUrl)
  const port = url.port || '5432'
  // As root, initdb and pg_ctl are run as the unprivileged `postgres` account (#264, native-postgres.mjs); a root
  // process with no such account fails here with an actionable message instead of an opaque initdb error.
  const plan = planPrivilege({
    euid: process.geteuid?.() ?? -1,
    hasCommand: commandExists,
    userExists: (name) => commandSucceeds(`id -u ${name}`),
  })
  const bin = { initdb: resolveBinary('initdb'), pg_ctl: resolveBinary('pg_ctl') }
  const dataDir = await mkdtemp(join(tmpdir(), 'steuereule-pg-'))
  const commands = nativePostgresCommands({ plan, bin, dataDir, dbUser: decodeURIComponent(url.username), port })
  // The temp directory is created by (and owned by) this process; the server's account must own it before initdb.
  // cwd is the data directory too: the repository checkout may not be readable by that account.
  if (commands.chown) run(commands.chown)
  run(commands.initdb, { cwd: dataDir })
  run(commands.start, { cwd: dataDir })
  await waitUntil(() => pgIsReady(databaseUrl), { timeoutMs: DEFAULTS.postgresHealthTimeoutMs, label: 'native postgres to become ready' })
  run(`createdb -h ${url.hostname} -p ${port} -U ${decodeURIComponent(url.username)} ${url.pathname.slice(1)}`)
  console.log(`[stack] Postgres up via native binaries at ${dataDir} (docker was unreachable${plan.runAs ? `; initdb/pg_ctl run as ${plan.runAs.user} because this process is root` : ''}).`)
  return async () => {
    run(commands.stop, { cwd: dataDir })
    await rm(dataDir, { recursive: true, force: true })
  }
}

/**
 * BOOT MODE step 2 — the receipt object storage (ADR-0123, see this file's header comment). Returns the API
 * environment it implies and a teardown fn. No native fallback: without docker it fails with what to do instead.
 */
async function startObjectStorage() {
  const external = process.env.RECEIPT_STORAGE_S3_ENDPOINT
  if (external) {
    await waitUntil(() => httpAnswers(external), { timeoutMs: DEFAULTS.objectStorageReachableTimeoutMs, label: `the S3 endpoint RECEIPT_STORAGE_S3_ENDPOINT (${external}) to answer` })
    console.log(`[stack] Receipt storage: the S3 endpoint ${external} from RECEIPT_STORAGE_S3_ENDPOINT (no MinIO started; its bucket must exist).`)
    return { apiEnv: {}, teardown: async () => {} }
  }

  const minioPort = process.env.E2E_MINIO_PORT ? Number(process.env.E2E_MINIO_PORT) : DEFAULT_MINIO_PORT
  if (!Number.isInteger(minioPort) || minioPort < 1 || minioPort > 65534) {
    throw new Error(`stack.mjs: E2E_MINIO_PORT must be a TCP port (1-65534; the console takes the next one), got ${JSON.stringify(process.env.E2E_MINIO_PORT)}.`)
  }
  const composeEnv = { ...process.env, MINIO_PORT: String(minioPort), MINIO_CONSOLE_PORT: String(minioPort + 1) }
  const endpoint = `http://localhost:${minioPort}`
  try {
    run(`${COMPOSE} up -d --wait minio`, { env: composeEnv, timeout: DEFAULTS.objectStorageStartTimeoutMs })
    // `run` returns mc's exit code: a bucket that could not be created fails here, not on the first upload.
    run(`${COMPOSE} run --rm --no-deps minio-init`, { env: composeEnv, timeout: DEFAULTS.objectStorageStartTimeoutMs })
  } catch (dockerError) {
    throw new Error(
      'stack.mjs: the receipt object storage (docker compose services minio and minio-init) could not be started. ' +
        'The API stores receipt files in an S3 bucket (ADR-0123) and there is no native fallback for it. Start docker, ' +
        'or set RECEIPT_STORAGE_S3_ENDPOINT (and RECEIPT_STORAGE_BUCKET, RECEIPT_STORAGE_S3_ACCESS_KEY_ID, ' +
        'RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY if they differ from the API defaults) to a reachable S3 endpoint whose bucket exists. ' +
        `Docker error: ${dockerError.message}`,
      { cause: dockerError },
    )
  }
  console.log(`[stack] Receipt storage up via docker compose (MinIO at ${endpoint}, bucket created by minio-init).`)
  return {
    apiEnv: { RECEIPT_STORAGE_S3_ENDPOINT: endpoint },
    // Containers only: the named volume goes with the Postgres teardown's `down -v` of the same compose project.
    teardown: async () => run(`${COMPOSE} rm --stop --force -v minio minio-init`, { env: composeEnv }),
  }
}

/**
 * BOOT MODE step 3 — the malware scan (ADR-0124, see this file's header comment). Returns the API environment it
 * implies and a teardown fn.
 */
async function startMalwareScanner() {
  if (process.env.MALWARE_SCAN_CLAMD_HOST) {
    console.log(`[stack] Malware scan: clamd at ${process.env.MALWARE_SCAN_CLAMD_HOST}:${process.env.MALWARE_SCAN_CLAMD_PORT ?? DEFAULT_CLAMD_PORT} from MALWARE_SCAN_CLAMD_HOST (none started).`)
    return { apiEnv: {}, teardown: async () => {} }
  }
  const clamdPort = process.env.E2E_CLAMD_PORT ? Number(process.env.E2E_CLAMD_PORT) : DEFAULT_CLAMD_PORT
  if (!Number.isInteger(clamdPort) || clamdPort < 1 || clamdPort > 65535) {
    throw new Error(`stack.mjs: E2E_CLAMD_PORT must be a TCP port, got ${JSON.stringify(process.env.E2E_CLAMD_PORT)}.`)
  }
  const composeEnv = { ...process.env, CLAMD_PORT: String(clamdPort) }
  try {
    run(`${COMPOSE} up -d --wait clamav`, { env: composeEnv, timeout: DEFAULTS.malwareScannerStartTimeoutMs })
  } catch (dockerError) {
    throw new Error(
      'stack.mjs: the malware scanner (docker compose service clamav) could not be started. Every upload is scanned and ' +
        'refused without a verdict (ADR-0124). Start docker, or set MALWARE_SCAN_CLAMD_HOST (and MALWARE_SCAN_CLAMD_PORT) ' +
        `to a running clamd. Docker error: ${dockerError.message}`,
      { cause: dockerError },
    )
  }
  console.log(`[stack] Malware scan up via docker compose (clamd at 127.0.0.1:${clamdPort}, signatures loaded).`)
  return {
    apiEnv: clamdPort === DEFAULT_CLAMD_PORT ? {} : { MALWARE_SCAN_CLAMD_PORT: String(clamdPort) },
    teardown: async () => run(`${COMPOSE} rm --stop --force -v clamav`, { env: composeEnv }),
  }
}

function commandSucceeds(command) {
  try {
    execSync(command, { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

function commandExists(binary) {
  return commandSucceeds(`command -v ${binary}`)
}

/** Absolute path of a binary: the unprivileged account may not have the distribution's versioned bin dir on PATH. */
function resolveBinary(binary) {
  return execSync(`command -v ${binary}`, { stdio: 'pipe', encoding: 'utf8' }).trim()
}

/** BOOT MODE step 3 — migrate + build + boot the compiled API. Returns a teardown fn. */
async function startApi({ apiOrigin, apiPort, webOrigin, databaseUrl, env }) {
  const apiEnv = {
    // ADR-0101 §20: the self-employment switch is on by default; the booted stack pins the Gewerbe-Gate path
    // the scenarios were written for (scenario 09). A caller's env or `apiEnv` can still turn it on (09b).
    SELBSTSTAENDIGE_ENABLED: 'false',
    ...process.env,
    ...env,
    DATABASE_URL: databaseUrl,
    PORT: apiPort,
    BETTER_AUTH_URL: apiOrigin,
    CORS_ALLOWED_ORIGINS: webOrigin,
    WEB_APP_URL: webOrigin,
  }
  run('pnpm --filter @steuereule/api prisma:generate', { env: apiEnv })
  run('pnpm --filter @steuereule/api migrate:deploy', { env: apiEnv })
  run('pnpm --filter @steuereule/api build', { env: apiEnv })

  const child = spawn('node', ['--import', 'tsx', 'dist/main.js'], {
    cwd: join(REPO_ROOT, 'apps/api'),
    env: apiEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logLines = []
  child.stdout.on('data', (chunk) => logLines.push(chunk.toString()))
  child.stderr.on('data', (chunk) => logLines.push(chunk.toString()))

  await waitUntil(() => httpReachable(`${apiOrigin}/v1/profile`), { timeoutMs: 30_000, label: 'the API to answer GET /v1/profile' }).catch((error) => {
    throw new Error(`${error.message}\n--- API log so far ---\n${logLines.join('')}`)
  })
  console.log(`[stack] API up at ${apiOrigin} (pid ${child.pid}).`)
  return async () => {
    child.kill()
  }
}

/** BOOT MODE step 4 — `expo export --clear` + serve the bundle on its own origin. Returns a
 *  teardown fn. `--clear` is load-bearing, not defensive (see the README): Metro caches the
 *  `EXPO_PUBLIC_API_BASE_URL` a prior export baked in, so a second export with a different API
 *  origin and no `--clear` silently ships the STALE origin — a class of bug that looks exactly
 *  like a CORS failure and wastes real time being misdiagnosed as one. */
async function startWeb({ apiOrigin, webOrigin, webPort }) {
  run(`pnpm --filter @steuereule/mobile-web exec expo export --platform web --clear`, {
    env: { ...process.env, EXPO_PUBLIC_API_BASE_URL: apiOrigin },
  })
  const server = await startStaticServer(join(REPO_ROOT, 'apps/mobile-web/dist'), webPort, 'localhost')
  await waitUntil(() => httpReachable(`${webOrigin}/`), { timeoutMs: 10_000, label: 'the exported web bundle to answer' })
  console.log(`[stack] Web bundle up at ${webOrigin}.`)
  return async () => new Promise((resolvePromise) => server.close(() => resolvePromise()))
}

/**
 * Brings the stack up (attach to CI's own, or boot a fresh one locally) and returns
 * `{ apiOrigin, webOrigin, sql, stop }`. `options.boot` forces boot mode even if the attach-mode
 * env vars happen to be set (useful for locally reproducing exactly what CI's job does, on a
 * second, disposable stack, without touching whatever else is running).
 */
export async function startStack(options = {}) {
  const attachModeEnvPresent = process.env.API_ORIGIN && process.env.WEB_ORIGIN && process.env.DATABASE_URL
  const boot = options.boot ?? !attachModeEnvPresent

  if (!boot) {
    console.log('[stack] ATTACH mode — API_ORIGIN/WEB_ORIGIN/DATABASE_URL already set, reusing the caller\'s own stack.')
    const apiOrigin = process.env.API_ORIGIN
    const webOrigin = process.env.WEB_ORIGIN
    // Musti's #263 review, F1: BOOT proves both origins answer before returning (the two
    // waitUntil(httpReachable(...)) calls inside startApi/startWeb below); ATTACH used to
    // return the same-shaped { apiOrigin, webOrigin } on faith alone — one function making two
    // different assertions depending on which environment happens to be calling it. A caller
    // can't tell which mode it got from the return value, so a dead origin in ATTACH surfaced
    // only as a confusing failure several assertions later in whatever gate script called
    // startStack(), not here, at the one place that actually knows. Both modes now make the
    // identical claim: this function does not return an origin it hasn't itself confirmed
    // answers, in ATTACH exactly as much as in BOOT.
    await waitUntil(() => httpReachable(`${apiOrigin}/v1/profile`), { timeoutMs: 10_000, label: `ATTACH mode's API_ORIGIN (${apiOrigin}) to answer GET /v1/profile` })
    await waitUntil(() => httpReachable(`${webOrigin}/`), { timeoutMs: 10_000, label: `ATTACH mode's WEB_ORIGIN (${webOrigin}) to answer` })
    return {
      apiOrigin,
      webOrigin,
      sql: makeSql(process.env.DATABASE_URL),
      stop: async () => {},
    }
  }

  console.log('[stack] BOOT mode — starting Postgres, the receipt storage, the API and the exported web bundle from scratch.')
  // Option > E2E_API_PORT / E2E_WEB_PORT / E2E_POSTGRES_PORT > default; origins and database URL follow the ports (#114).
  const { apiOrigin, webOrigin, databaseUrl, apiPort, webPort } = resolveBootConfig(options)

  const teardowns = []
  try {
    teardowns.push(await startPostgres(databaseUrl))
    const objectStorage = await startObjectStorage()
    teardowns.push(objectStorage.teardown)
    const malwareScanner = await startMalwareScanner()
    teardowns.push(malwareScanner.teardown)
    teardowns.push(await startApi({ apiOrigin, apiPort: String(apiPort), webOrigin, databaseUrl, env: { ...objectStorage.apiEnv, ...malwareScanner.apiEnv, ...options.apiEnv } }))
    teardowns.push(await startWeb({ apiOrigin, webOrigin, webPort }))
  } catch (error) {
    // Tear down whatever DID start before propagating — a failed boot must not leak a Postgres
    // container/native process or a bound port for the next run to trip over.
    await stopAll(teardowns)
    throw error
  }

  return {
    apiOrigin,
    webOrigin,
    sql: makeSql(databaseUrl),
    stop: () => stopAll(teardowns),
  }
}

async function stopAll(teardowns) {
  for (const teardown of teardowns.toReversed()) {
    await teardown().catch((error) => console.warn(`[stack] teardown step failed (continuing): ${error.message}`))
  }
}

// CLI entry point — `node e2e/harness/stack.mjs` boots the stack standalone and leaves it
// running (prints the origins, does not call `stop()`) for a contributor who just wants a real
// local seeded stack to click through by hand. Ctrl-C leaves the processes running, matching
// `docker-compose.yml`'s own detached-by-default local-dev shape — run `docker compose down` /
// kill the printed PIDs yourself, the same as any other local-dev boot in this repo.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  if (!existsSync(join(REPO_ROOT, 'package.json'))) {
    // A loud, named failure here is cheaper than a confusing ENOENT three functions later if
    // this module is ever relocated without updating the `../../` root computation above.
    throw new Error(`stack.mjs: computed REPO_ROOT ${REPO_ROOT} does not look like the repo root (no package.json).`)
  }
  const stack = await startStack({ boot: true })
  console.log(`\n[stack] Ready.\n  API: ${stack.apiOrigin}\n  Web: ${stack.webOrigin}\n`)
}
