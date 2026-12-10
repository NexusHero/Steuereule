#!/usr/bin/env bash
# Backup and restore of the tax-data database (CI job `correctness: backup and restore (postgres)`, CRA Annex I
# Part I (2)(h)): a migrated, seeded database is backed up with pg_dump, restored into an empty database of the same
# cluster with pg_restore, and the two are compared. It proves the procedure and that a restore carries everything
# the schema relies on — tables, row-level security, the append-only triggers, functions, grants, the migration
# history. It does not prove that the production backups (Cloud SQL, infra/gcp/main.tf) exist or can be read.
#
# Needs DATABASE_URL (a migrated database, owner login) and docker for the client tools of the same major version.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point at the migrated database}"
PG_IMAGE="${PG_IMAGE:-postgres:16}"
"$(dirname "$0")/pull-image.sh" "$PG_IMAGE"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# The client tools run in a container and talk through stdin and stdout: no folder is shared with it.
pg() { docker run --rm -i --network host "$PG_IMAGE" "$@"; }

SOURCE="$DATABASE_URL"
RESTORED_DB="restore_check_$$"
# The same server and login, another database.
RESTORED="$(node -e 'const u = new URL(process.argv[1]); u.pathname = "/" + process.argv[2]; console.log(u.href)' "$SOURCE" "$RESTORED_DB")"
ADMIN="$(node -e 'const u = new URL(process.argv[1]); u.pathname = "/postgres"; console.log(u.href)' "$SOURCE")"

# pg_dump 16.10 and later write a random \restrict key into plain dumps; it differs on every run and says nothing.
# An empty dump would compare equal to another empty one, so a dump without content stops the test.
dump() {
  local url="$1" kind="$2" out="$3"
  pg pg_dump "--$kind" "$url" | grep -v -E '^\\(un)?restrict ' > "$out"
  [[ -s "$out" ]] || { echo "restore: pg_dump --$kind of $url wrote nothing." >&2; exit 1; }
}

echo "backup: pg_dump (custom format)"
pg pg_dump --format=custom "$SOURCE" > "$WORK/backup.dump"
[[ -s "$WORK/backup.dump" ]] || { echo "restore: the backup is empty." >&2; exit 1; }

echo "restore: into the empty database $RESTORED_DB"
pg psql "$ADMIN" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"$RESTORED_DB\""
cleanup_db() { pg psql "$ADMIN" -q -c "DROP DATABASE IF EXISTS \"$RESTORED_DB\"" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup_db EXIT
pg pg_restore --exit-on-error --dbname="$RESTORED" < "$WORK/backup.dump"

echo "compare: schema (tables, policies, triggers, functions, grants)"
dump "$SOURCE" schema-only "$WORK/schema-source.sql"
dump "$RESTORED" schema-only "$WORK/schema-restored.sql"
diff "$WORK/schema-source.sql" "$WORK/schema-restored.sql" ||
  { echo "restore: the schema of the restored database differs from the source." >&2; exit 1; }

echo "compare: data"
dump "$SOURCE" data-only "$WORK/data-source.sql"
dump "$RESTORED" data-only "$WORK/data-restored.sql"
# Row order inside a COPY block is physical order, which a restore need not keep; the rows themselves must match.
sort "$WORK/data-source.sql" > "$WORK/data-source.sorted"
sort "$WORK/data-restored.sql" > "$WORK/data-restored.sorted"
diff "$WORK/data-source.sorted" "$WORK/data-restored.sorted" ||
  { echo "restore: the data of the restored database differs from the source." >&2; exit 1; }

# A comparison of two empty databases proves nothing: the source must hold rows.
ROWS=$(pg psql "$RESTORED" -At -c 'SELECT count(*) FROM "Profile"')
[[ "$ROWS" -gt 0 ]] || { echo "restore: the source held no profile rows; seed the database first." >&2; exit 1; }
TRIGGERS=$(pg psql "$RESTORED" -At -c "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%append_only'")
[[ "$TRIGGERS" -gt 0 ]] || { echo "restore: the append-only triggers are missing in the restored database." >&2; exit 1; }

echo "compare: migration history (prisma migrate status)"
DATABASE_URL="$RESTORED" pnpm --filter @steuereule/api exec prisma migrate status

echo "restore: identical schema and data, $ROWS profile rows, $TRIGGERS append-only triggers, migrations up to date."
