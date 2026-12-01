// node --test scripts/checks/migration-safety-check.test.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BASELINE_FILE, contractMarker, findUnsafeStatements, findViolations, readMigrations } from './migration-safety-check.mjs'

const migration = (name, sql) => ({ id: `apps/api/prisma/migrations/${name}`, name, sql })
const empty = { cutoff: '20261207090000_x', migrations: {} }

test('expand-only statements pass', () => {
  const sql = `
    CREATE TABLE "Neu" ("id" TEXT NOT NULL, "wert" TEXT NOT NULL, CONSTRAINT "Neu_pkey" PRIMARY KEY ("id"));
    ALTER TABLE "Alt" ADD COLUMN "optional" TEXT, ADD COLUMN "mitDefault" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "Alt" ALTER COLUMN "vorjahr" DROP NOT NULL, ALTER COLUMN "x" DROP DEFAULT;
    ALTER TABLE "Alt" ADD CONSTRAINT "Alt_fk" FOREIGN KEY ("a") REFERENCES "B"("id") ON DELETE CASCADE;
    ALTER TABLE "Alt" DROP CONSTRAINT "Alt_old_fk";
    ALTER TABLE "Alt" RENAME CONSTRAINT "a" TO "b";
    ALTER INDEX "a_idx" RENAME TO "b_idx";
    DROP INDEX "c_idx";
    DROP POLICY p11_owner ON "Alt";
    UPDATE "Alt" SET "optional" = 'x' WHERE "optional" IS NULL;`
  assert.deepEqual(findUnsafeStatements(sql), [])
})

test('every contracting statement is found', () => {
  const sql = `
    DROP TABLE "RateLimit";
    ALTER TABLE "A" RENAME TO "B";
    ALTER TABLE "A" RENAME COLUMN "x" TO "y";
    ALTER TABLE "A" RENAME "x" TO "y";
    ALTER TABLE "A" DROP COLUMN "x";
    ALTER TABLE "A" DROP "x";
    ALTER TABLE "A" DROP COLUMN IF EXISTS "x";
    ALTER TABLE "A" ALTER COLUMN "x" TYPE INTEGER;
    ALTER TABLE "A" ALTER COLUMN "x" SET DATA TYPE INTEGER USING "x"::integer;
    ALTER TABLE "A" ALTER COLUMN "x" SET NOT NULL;
    ALTER TABLE "A" ADD COLUMN "x" TEXT NOT NULL;`
  assert.deepEqual(findUnsafeStatements(sql), [
    'DROP TABLE: DROP TABLE "RateLimit"',
    'RENAME TABLE: ALTER TABLE "A" RENAME TO "B"',
    'RENAME COLUMN "x" of "A"',
    'RENAME COLUMN "x" of "A"',
    'DROP COLUMN "x" of "A"',
    'DROP COLUMN "x" of "A"',
    'DROP COLUMN "x" of "A"',
    'ALTER COLUMN "x" of "A" … TYPE',
    'ALTER COLUMN "x" of "A" … TYPE',
    'SET NOT NULL on "x" of "A"',
    'ADD COLUMN "x" of "A" NOT NULL without DEFAULT',
  ])
})

test('each action of a multi-action ALTER TABLE is read on its own', () => {
  const sql = `ALTER TABLE "Kennzeichnung"
    ALTER COLUMN "vorjahr" DROP NOT NULL,
    ADD COLUMN "anlage" TEXT,
    ADD COLUMN "betrag" NUMERIC(10, 2) NOT NULL,
    ALTER COLUMN "anlage" SET NOT NULL;`
  assert.deepEqual(findUnsafeStatements(sql), ['ADD COLUMN "betrag" of "Kennzeichnung" NOT NULL without DEFAULT', 'SET NOT NULL on "anlage" of "Kennzeichnung"'])
})

test('comments, string literals and dollar-quoted bodies are not read as statements', () => {
  const sql = `
    -- ALTER TABLE "A" DROP COLUMN "x";
    /* DROP TABLE "B"; */
    UPDATE "A" SET "note" = 'ALTER TABLE "A" DROP COLUMN "x"; it''s text';
    DO $$ BEGIN EXECUTE 'DROP TABLE "C"'; END $$;
    CREATE FUNCTION f() RETURNS void AS $body$ ALTER TABLE "A" DROP COLUMN "y"; $body$ LANGUAGE sql;`
  assert.deepEqual(findUnsafeStatements(sql), [])
})

test('a contracting migration passes only with a contract marker that gives a reason', () => {
  const drop = 'ALTER TABLE "Freischaltung" DROP COLUMN "anfechtung";'
  assert.equal(findViolations([migration('20270101000000_drop', drop)], empty).length, 1)
  assert.equal(contractMarker(`-- contract:\n${drop}`), null)
  assert.equal(contractMarker(`-- contract:   \n${drop}`), null)
  const marked = `-- contract: ADR-0055 phase 3; the code stopped reading "anfechtung" in PR #631.\n${drop}`
  assert.equal(contractMarker(marked), 'ADR-0055 phase 3; the code stopped reading "anfechtung" in PR #631.')
  assert.deepEqual(findViolations([migration('20270101000000_drop', marked)], empty), [])
})

test('the marker is a comment line of its own, not text inside a statement', () => {
  assert.equal(contractMarker(`UPDATE "A" SET "n" = '-- contract: no';`), null)
})

test('the baseline only shrinks: a new, a vanished and a clean entry each fail', () => {
  const baseline = {
    cutoff: '20261207090000_unlock_disputes_by_id',
    migrations: {
      'apps/api/prisma/migrations/20261207090000_unlock_disputes_by_id': 'drop in one step',
      'apps/api/prisma/migrations/20270101000000_new': 'a new one',
      'apps/api/prisma/migrations/20261001000000_gone': 'removed',
      'apps/api/prisma/migrations/20261002000000_clean': 'nothing to find',
    },
  }
  const migrations = [
    migration('20261207090000_unlock_disputes_by_id', 'ALTER TABLE "F" DROP COLUMN "a";'),
    migration('20270101000000_new', 'ALTER TABLE "F" DROP COLUMN "b";'),
    migration('20261002000000_clean', 'ALTER TABLE "F" ADD COLUMN "c" TEXT;'),
  ]
  assert.deepEqual(findViolations(migrations, baseline), [
    `${BASELINE_FILE}: "apps/api/prisma/migrations/20270101000000_new" is newer than the cutoff 20261207090000_unlock_disputes_by_id; a new migration takes a "-- contract:" marker, not a baseline entry`,
    `${BASELINE_FILE}: "apps/api/prisma/migrations/20261001000000_gone" names no migration; remove the entry`,
    `${BASELINE_FILE}: "apps/api/prisma/migrations/20261002000000_clean" has no finding any more; remove the entry`,
  ])
})

test('a baseline entry needs a reason', () => {
  const migrations = [migration('20261001000000_old', 'DROP TABLE "X";')]
  assert.deepEqual(findViolations(migrations, { cutoff: '20261207090000_x', migrations: { 'apps/api/prisma/migrations/20261001000000_old': ' ' } }), [
    `${BASELINE_FILE}: "apps/api/prisma/migrations/20261001000000_old" gives no reason`,
  ])
})

test('migrations are read from every configured directory, keystore included', () => {
  const root = mkdtempSync(join(tmpdir(), 'migration-safety-'))
  for (const [dir, name, sql] of [
    ['a/migrations', '20260101000000_one', 'SELECT 1;'],
    ['b/migrations', '20260102000000_two', 'DROP TABLE "T";'],
  ]) {
    mkdirSync(join(root, dir, name), { recursive: true })
    writeFileSync(join(root, dir, name, 'migration.sql'), sql)
  }
  const migrations = readMigrations(root, ['a/migrations', 'b/migrations', 'missing/migrations'])
  assert.deepEqual(migrations.map((m) => m.id), ['a/migrations/20260101000000_one', 'b/migrations/20260102000000_two'])
  assert.deepEqual(findViolations(migrations, empty).length, 1)
})

test('the repository migrations pass against the committed baseline', () => {
  const baseline = JSON.parse(readFileSync(new URL('../../' + BASELINE_FILE, import.meta.url), 'utf8'))
  assert.deepEqual(findViolations(readMigrations(), baseline), [])
})
