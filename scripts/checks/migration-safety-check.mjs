// ADR-0055 (expand and contract): during a rolling deploy the previous revision keeps running against the migrated
// database, so a migration must not take away what that revision still reads or writes. This check reads every
// Prisma migration of the API (tax-data database and keystore) and fails on the statements that do:
//
//   DROP TABLE, ALTER TABLE … RENAME TO, ALTER TABLE … DROP [COLUMN], ALTER TABLE … RENAME [COLUMN] … TO,
//   ALTER [COLUMN] … [SET DATA] TYPE, ALTER [COLUMN] … SET NOT NULL, ADD [COLUMN] … NOT NULL without a DEFAULT.
//
// Such a statement belongs to a contract migration: one that runs a release after the code stopped using the
// column or table. It passes when its migration.sql carries the marker
//
//   -- contract: <why it is safe: the release (PR or version) that stopped using it>
//
// Applied migrations cannot be edited (Prisma compares their checksums), so the ones that broke the rule before
// this check existed are listed in migration-safety-baseline.json, one reason each. The baseline only shrinks: an
// entry must still name an existing migration with a finding, and no entry may be newer than its `cutoff`, so a new
// migration cannot be added to it. Plain Node, no SQL parser: comments, string literals and dollar-quoted bodies
// are blanked out, the rest is split into statements on `;`, and ALTER TABLE actions on top-level commas.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('../../', import.meta.url).pathname
export const MIGRATION_DIRS = ['apps/api/prisma/migrations', 'apps/api/prisma/keystore/migrations']
export const BASELINE_FILE = 'scripts/checks/migration-safety-baseline.json'

/** The reason of the `-- contract:` marker, or null when the migration carries none (or one without a reason). */
export function contractMarker(sql) {
  const match = /^[ \t]*--[ \t]*contract:[ \t]*(\S.*)$/im.exec(sql)
  return match === null ? null : match[1].trim()
}

/** The SQL with comments removed and string literals and dollar-quoted bodies blanked out. */
export function stripNonCode(sql) {
  let out = ''
  let i = 0
  while (i < sql.length) {
    const rest = sql.slice(i)
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i)
      i = end === -1 ? sql.length : end
      continue
    }
    if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', i + 2)
      i = end === -1 ? sql.length : end + 2
      out += ' '
      continue
    }
    const dollar = /^\$[A-Za-z_]*\$/.exec(rest)
    if (dollar !== null) {
      const end = sql.indexOf(dollar[0], i + dollar[0].length)
      i = end === -1 ? sql.length : end + dollar[0].length
      out += "''"
      continue
    }
    if (sql[i] === "'") {
      let j = i + 1
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1
      i = j + 1
      out += "''"
      continue
    }
    out += sql[i]
    i += 1
  }
  return out
}

/** Splits at commas outside parentheses: the actions of one ALTER TABLE. */
function topLevelParts(text) {
  const parts = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') depth -= 1
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((p) => p.trim()).filter((p) => p.length > 0)
}

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][\w$]*)`
// What may follow DROP in an ALTER TABLE action without it being a column.
const DROP_NOT_A_COLUMN = /^DROP\s+(?:CONSTRAINT|DEFAULT|NOT\s+NULL|IDENTITY|EXPRESSION)\b/i

/** The findings of one migration's SQL, each a short description of the statement that breaks the rule. */
export function findUnsafeStatements(sql) {
  const findings = []
  for (const raw of stripNonCode(sql).split(';')) {
    const statement = raw.replace(/\s+/g, ' ').trim()
    if (statement === '') continue
    if (/^DROP TABLE\b/i.test(statement)) {
      findings.push(`DROP TABLE: ${statement}`)
      continue
    }
    const alter = new RegExp(String.raw`^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(${IDENT}(?:\.${IDENT})?) (.*)$`, 'i').exec(statement)
    if (alter === null) continue
    const [, table, actions] = alter
    if (/^RENAME TO\b/i.test(actions)) {
      findings.push(`RENAME TABLE: ${statement}`)
      continue
    }
    const renameColumn = new RegExp(String.raw`^RENAME (?:COLUMN )?(${IDENT}) TO\b`, 'i').exec(actions)
    if (renameColumn !== null && !/^RENAME CONSTRAINT\b/i.test(actions)) {
      findings.push(`RENAME COLUMN ${renameColumn[1]} of ${table}`)
      continue
    }
    for (const action of topLevelParts(actions)) {
      const drop = new RegExp(String.raw`^DROP (?:COLUMN )?(?:IF EXISTS )?(${IDENT})`, 'i').exec(action)
      if (drop !== null && !DROP_NOT_A_COLUMN.test(action)) findings.push(`DROP COLUMN ${drop[1]} of ${table}`)
      const type = new RegExp(String.raw`^ALTER (?:COLUMN )?(${IDENT}) (?:SET DATA )?TYPE\b`, 'i').exec(action)
      if (type !== null) findings.push(`ALTER COLUMN ${type[1]} of ${table} … TYPE`)
      const setNotNull = new RegExp(String.raw`^ALTER (?:COLUMN )?(${IDENT}) SET NOT NULL\b`, 'i').exec(action)
      if (setNotNull !== null) findings.push(`SET NOT NULL on ${setNotNull[1]} of ${table}`)
      const add = new RegExp(String.raw`^ADD (?:COLUMN )?(?:IF NOT EXISTS )?(${IDENT})`, 'i').exec(action)
      if (add !== null && !/^ADD (?:CONSTRAINT|PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|EXCLUDE)\b/i.test(action) && /\bNOT NULL\b/i.test(action) && !/\bDEFAULT\b/i.test(action)) {
        findings.push(`ADD COLUMN ${add[1]} of ${table} NOT NULL without DEFAULT`)
      }
    }
  }
  return findings
}

/** Every migration of the given directories: `<dir>/<name>` and its SQL. */
export function readMigrations(root = ROOT, dirs = MIGRATION_DIRS) {
  const migrations = []
  for (const dir of dirs) {
    const full = join(root, dir)
    if (!existsSync(full)) continue
    for (const entry of readdirSync(full, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(full, entry.name, 'migration.sql')
      if (existsSync(file)) migrations.push({ id: `${dir}/${entry.name}`, name: entry.name, sql: readFileSync(file, 'utf8') })
    }
  }
  return migrations
}

/**
 * The violations of the migrations against the rule and the baseline `{ cutoff, migrations: { <id>: <reason> } }`.
 * A migration with findings passes when it carries a contract marker or a baseline entry; a baseline entry fails
 * when its migration is gone, has no finding left, is newer than the cutoff, or gives no reason.
 */
export function findViolations(migrations, baseline) {
  const violations = []
  const entries = baseline.migrations ?? {}
  const byId = new Map(migrations.map((m) => [m.id, m]))
  for (const migration of migrations) {
    const findings = findUnsafeStatements(migration.sql)
    if (findings.length === 0 || contractMarker(migration.sql) !== null || migration.id in entries) continue
    for (const finding of findings) {
      violations.push(`${migration.id}: ${finding} — expand-only migrations (ADR-0055); a contract step needs a "-- contract: <reason, the release that stopped using it>" line`)
    }
  }
  for (const [id, reason] of Object.entries(entries)) {
    const migration = byId.get(id)
    if (migration === undefined) violations.push(`${BASELINE_FILE}: "${id}" names no migration; remove the entry`)
    else if (findUnsafeStatements(migration.sql).length === 0) violations.push(`${BASELINE_FILE}: "${id}" has no finding any more; remove the entry`)
    if (typeof reason !== 'string' || reason.trim() === '') violations.push(`${BASELINE_FILE}: "${id}" gives no reason`)
    const name = id.split('/').pop() ?? ''
    if (typeof baseline.cutoff !== 'string' || name.localeCompare(baseline.cutoff) > 0) {
      violations.push(`${BASELINE_FILE}: "${id}" is newer than the cutoff ${baseline.cutoff}; a new migration takes a "-- contract:" marker, not a baseline entry`)
    }
  }
  return violations
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE_FILE), 'utf8'))
  const migrations = readMigrations()
  const violations = findViolations(migrations, baseline)
  if (violations.length > 0) {
    for (const v of violations) console.error(`::error::${v}`)
    process.exit(1)
  }
  console.log(`migration-safety-check: ${migrations.length} migrations, none drops, renames or narrows a column or table outside a contract step (ADR-0055).`)
}
