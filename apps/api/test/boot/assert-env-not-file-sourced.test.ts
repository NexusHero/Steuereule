// #284 — Musti's ruling, acceptance table (comment `5208627499`), as it reads under Prisma 7.
//
// Prisma 7's client reads no `.env` (row 5 measures that). Rows 1, 2 and 4 keep the guard's control proof
// with a stand-in: a module imported by `app.module.ts` that merges the file fill-only, as the Prisma 6
// client did. The guard does not depend on who fills the environment during start-up.
//
// | # | Source tree                          | Env supplied       | .env present | Expected                             |
// |---|--------------------------------------|--------------------|--------------|--------------------------------------|
// | 1 | a dependency merges .env at import   | guarded vars unset | yes          | refuses, names the vars and the file |
// | 2 | a dependency merges .env at import   | all supplied       | yes          | starts — F6, no wrongful rejection   |
// | 3 | real client                          | all supplied       | yes          | starts                               |
// | 4 | control proof                        | —                  | —            | move the snapshot import below       |
// |   |                                      |                    |              | ./app.module.js → case 1 goes red    |
// | 5 | real client                          | guarded vars unset | yes          | the file is not read: the process    |
// |   |                                      |                    |              | stops on its missing configuration   |
//
// "Starts" here means the same thing it means throughout this test tier (no live
// Postgres — that positive path is CI's `smoke` job, see database-boot-guard.test.ts's
// own header comment): OUR guard does not refuse. Every case below supplies a
// DATABASE_URL nothing is listening on, so a case that gets past this guard predictably
// fails a few hundred ms later at `assertDatabaseReachable()`'s own, DIFFERENT,
// already-proven-separately reachability finding — proof this control let it through,
// not proof the server fully came up.
//
// Reuses `runServer()`/`failsafeFor()` from ./support/run-server.ts (Musti: "Do not
// build a second harness") and the client-generation fixture from
// ./support/env-snapshot-client-fixtures.ts (built once in `beforeAll`, per his
// "generate once per state in setup, not per test").
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildClientFixtures, type ClientFixtures } from './support/env-snapshot-client-fixtures.js'
import { failsafeFor, runServer } from './support/run-server.js'

const CASE_TIMEOUT_MS = 30_000
const SETUP_TIMEOUT_MS = 60_000
const COMPILE_TIMEOUT_MS = 180_000
// The Dockerfile's CMD: node runs the tsc output, tsx only loads packages/core's TypeScript source.
const DIST_RUNNER_ARGS = ['--import', 'tsx']

// Explicit, distinct-from-the-fixture's-own values — proves case 2/3 aren't merely
// re-confirming the fixture's synthetic .env, but a genuinely operator-supplied
// configuration. DATABASE_URL points at a port nothing listens on (same shape
// database-boot-guard.test.ts already uses), so the NEXT guard fails fast.
const ALL_GUARDED_VARS_EXPLICITLY_SUPPLIED = {
  DATABASE_URL: 'postgresql://explicit-operator:explicit-operator@127.0.0.1:1/explicit-operator',
  GUEST_SESSION_SECRET: 'explicit-operator-guest-session-secret',
  PRISMA_FIELD_ENCRYPTION_KEY: 'k1.aesgcm256.MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
  BETTER_AUTH_SECRET: 'explicit-operator-better-auth-secret',
  BETTER_AUTH_URL: 'http://127.0.0.1:1',
  CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:1',
  PORT: '1',
}

/** The rest of a complete local production stack (loopback origins), for the configuration check that runs right
 *  after this guard (src/config/production-config.ts): without it rows 2 and 3 would stop there, not at the
 *  database reachability guard. */
const REST_OF_LOCAL_PRODUCTION_CONFIG = {
  WEB_APP_URL: 'http://127.0.0.1:1',
  TRUSTED_PROXIES: 'none',
  KEYSTORE_DATABASE_URL: 'postgresql://explicit-operator:explicit-operator@127.0.0.1:1/explicit-operator-keystore',
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: 'explicit-operator-email-hash-salt-0123456789',
  KEYSTORE_MASTER_KEY: 'explicit-operator-keystore-master-key-0123456789',
  RECEIPT_STORAGE_DRIVER: 's3',
  RECEIPT_STORAGE_BUCKET: 'explicit-operator-receipts',
}

const REFUSAL_PATTERN = /Refusing to start/

describe('assertEnvNotFileSourced — the real entry point, with and without a dependency that merges .env', () => {
  let fixtures: ClientFixtures

  beforeAll(() => {
    fixtures = buildClientFixtures()
  }, SETUP_TIMEOUT_MS)

  afterAll(() => {
    fixtures?.cleanup()
  })

  it(
    'row 1 — a dependency merges .env at import, guarded vars unset → refuses, names the vars and the file',
    async () => {
      const { code, output } = await runServer(
        { NODE_ENV: 'production', TSX_TSCONFIG_PATH: fixtures.withEnvTsconfigPath },
        CASE_TIMEOUT_MS,
        { entryPath: fixtures.withEnvEntryPath },
      )

      expect(code).not.toBe(0)
      expect(output).toMatch(REFUSAL_PATTERN)
      // Every one of the seven — this is the leak's whole blast radius, not just the
      // one variable a DATABASE_URL-only check would have caught.
      for (const name of [
        'DATABASE_URL',
        'GUEST_SESSION_SECRET',
        'PRISMA_FIELD_ENCRYPTION_KEY',
        'BETTER_AUTH_SECRET',
        'BETTER_AUTH_URL',
        'CORS_ALLOWED_ORIGINS',
        'PORT',
      ]) {
        expect(output).toContain(name)
      }
      // Names, never values (same rule as describeDatabaseTarget) — the fixture's own
      // synthetic secrets must not appear even though they are what actually leaked.
      expect(output).not.toContain('robin-284-fixture-guest-session-secret')
      expect(output).not.toContain('robin-284-fixture-better-auth-secret')
      expect(output).not.toContain('robin-284-fixture:robin-284-fixture')
      // Names A .env path as the likely source (the operator hint, not part of the
      // check itself). This fixture's own copy of assert-env-not-file-sourced.ts
      // computes it structurally from ITS OWN location — inside the copied tree,
      // not apps/api/src — so it correctly names <fixture>/.env rather than the
      // literal apps/api/.env; that exact, non-fixture-nested resolution is proven
      // separately in test/config/assert-env-not-file-sourced.test.ts.
      expect(output).toMatch(/\.env\b/)
    },
    CASE_TIMEOUT_MS,
  )

  it(
    'row 2 — a dependency merges .env at import, every guarded var explicitly supplied → starts (F6: no wrongful rejection)',
    async () => {
      const { output } = await runServer(
        {
          NODE_ENV: 'production',
          TSX_TSCONFIG_PATH: fixtures.withEnvTsconfigPath,
          ...ALL_GUARDED_VARS_EXPLICITLY_SUPPLIED,
          ...REST_OF_LOCAL_PRODUCTION_CONFIG,
        },
        CASE_TIMEOUT_MS,
        { entryPath: fixtures.withEnvEntryPath },
      )

      // Our guard must not be what stopped this — it must get all the way to the
      // NEXT, separate, already-proven guard (assertDatabaseReachable), refusing on
      // ITS finding instead.
      expect(output).not.toMatch(REFUSAL_PATTERN)
      expect(output).toMatch(/Cannot reach the database at 127\.0\.0\.1:1/)
    },
    CASE_TIMEOUT_MS,
  )

  it(
    'row 3 — real client, every guarded var explicitly supplied, .env present → starts',
    async () => {
      const { output } = await runServer(
        {
          NODE_ENV: 'production',
          TSX_TSCONFIG_PATH: fixtures.withoutEnvTsconfigPath,
          ...ALL_GUARDED_VARS_EXPLICITLY_SUPPLIED,
          ...REST_OF_LOCAL_PRODUCTION_CONFIG,
        },
        CASE_TIMEOUT_MS,
        { entryPath: fixtures.withoutEnvEntryPath },
      )

      expect(output).not.toMatch(REFUSAL_PATTERN)
      expect(output).toMatch(/Cannot reach the database at 127\.0\.0\.1:1/)
    },
    CASE_TIMEOUT_MS,
  )

  it(
    'row 5 — real client, guarded vars unset, .env present → the file is not read',
    async () => {
      const { code, output } = await runServer(
        { NODE_ENV: 'production', TSX_TSCONFIG_PATH: fixtures.withoutEnvTsconfigPath },
        CASE_TIMEOUT_MS,
        { entryPath: fixtures.withoutEnvEntryPath },
      )

      expect(code).not.toBe(0)
      // Nothing arrived from the file, so this guard has nothing to report; the configuration check stops the process.
      expect(output).not.toMatch(/were NOT set when it started/)
      expect(output).toMatch(/the production configuration is incomplete/)
      expect(output).toMatch(/DATABASE_URL: not set/)
      expect(output).not.toContain('robin-284-fixture')
    },
    CASE_TIMEOUT_MS,
  )

  // ADR-0021's control proof: row 1's own assertion ("refuses, names the vars"),
  // reapplied to a fixture whose ONLY difference is the env-snapshot import sitting
  // after ./app.module.js's — must now FAIL. That is what makes the ordering
  // invariant in main.ts (and its comment) a checked property instead of prose nobody
  // re-reads. `buildClientFixtures()` builds this fixture by deriving it from the
  // real, copied main.ts (never a hand-maintained second copy that could drift) and
  // asserts the reorder actually landed before handing back the path — Musti's
  // amendment to ADR-0021: confirm the break took before trusting the run it produces.
  it(
    'row 4 — control proof: moving the env-snapshot import below ./app.module.js makes the guard go blind (case 1 goes red)',
    async () => {
      const { output } = await runServer(
        { NODE_ENV: 'production', TSX_TSCONFIG_PATH: fixtures.withEnvTsconfigPath },
        CASE_TIMEOUT_MS,
        { entryPath: fixtures.withEnvBrokenOrderingEntryPath },
      )

      // The exact assertion row 1 makes — REFUSAL_PATTERN.toMatch — must NOT hold
      // here: the snapshot was captured AFTER the merge had already happened, so
      // every guarded var looks like it was "always" present and nothing appears to
      // have arrived. The process instead proceeds to the reachability guard, same as
      // rows 2/3 — silently running with values nobody set, which is the exact
      // vulnerability #284 is about.
      expect(output).not.toMatch(REFUSAL_PATTERN)
      expect(output).toMatch(/Cannot reach the database at 127\.0\.0\.1:1/)
    },
    CASE_TIMEOUT_MS,
  )

  // #314 — rows 1 and 4 again, one level down: against the COMPILED output under plain node, which is what the
  // Dockerfile runs (`node dist/main.js`). Rows 1-4 above run TypeScript source through tsx and would stay green if
  // a tsconfig change, a TypeScript upgrade or a bundler reordered or dropped the side-effect import in the
  // emitted JavaScript. (Booted as the image does, `node --import tsx dist/main.js`, not under bare node: tsx is
  // required because packages/core ships TypeScript source.) Same fixtures, same assertions as rows 1 and 4; only the build step and the runtime differ.
  describe('compiled with tsc, booted as the image does (#314)', () => {
    let compiledEntries: { entryPath: string; brokenOrderingEntryPath: string }

    beforeAll(() => {
      compiledEntries = fixtures.compileWithEnv()
    }, COMPILE_TIMEOUT_MS)

    it(
      'row 1 on dist — refuses, names the vars',
      async () => {
        const { code, output } = await runServer({ NODE_ENV: 'production' }, CASE_TIMEOUT_MS, {
          entryPath: compiledEntries.entryPath,
          runner: process.execPath,
          runnerArgs: DIST_RUNNER_ARGS,
        })
        expect(code).not.toBe(0)
        expect(output).toMatch(REFUSAL_PATTERN)
        expect(output).toContain('DATABASE_URL')
      },
      CASE_TIMEOUT_MS,
    )

    it(
      'row 4 on dist — control proof: the snapshot import below ./app.module.js makes the refusal disappear',
      async () => {
        const { output } = await runServer({ NODE_ENV: 'production' }, CASE_TIMEOUT_MS, {
          entryPath: compiledEntries.brokenOrderingEntryPath,
          runner: process.execPath,
          runnerArgs: DIST_RUNNER_ARGS,
        })
        expect(output).not.toMatch(REFUSAL_PATTERN)
        expect(output).toMatch(/Cannot reach the database at 127\.0\.0\.1:1/)
      },
      CASE_TIMEOUT_MS,
    )
  })
})

// failsafeFor is exercised end-to-end already by database-boot-guard.test.ts's own
// self-tests; re-asserting the derivation here would test the same pure function a
// second time for no new information. What's worth confirming locally is only that
// this file's own CASE_TIMEOUT_MS still derives a sane, strictly-smaller failsafe.
describe('this file’s own case timeout', () => {
  it('derives a failsafe strictly below CASE_TIMEOUT_MS', () => {
    expect(failsafeFor(CASE_TIMEOUT_MS)).toBeLessThan(CASE_TIMEOUT_MS)
  })
})
