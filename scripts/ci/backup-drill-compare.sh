#!/usr/bin/env bash
# Compares a database restored from a real Cloud SQL backup (workflow `Backup drill`, .github/workflows/backup-drill.yml)
# with a reference built from the repository: an empty database on REFERENCE_ADMIN_URL's server gets exactly the
# migrations the restored database records as applied, replayed from apps/api/prisma/migrations in order. The two
# must then have the same tables and columns, row-level security flags, policies, triggers, functions and indexes.
# The comparison reads the catalogs, not pg_dump output, so owners, grants and the logins of the production
# instance (which the reference does not have) do not count; the policies' roles do.
#
# Unlike scripts/ci/restore-test.sh (CI, pg_dump and pg_restore on one runner), this cannot compare data: production
# has moved on since the backup. It checks the data side by what a restore must carry: a migration history, and the
# append-only triggers. It prints the row count of every table for the drill summary.
#
# Needs RESTORED_URL (the restored database, owner login), REFERENCE_ADMIN_URL (a server where a database may be
# created, e.g. a postgres:16 service container) and docker for the client tools.
set -euo pipefail

: "${RESTORED_URL:?RESTORED_URL must point at the restored database}"
: "${REFERENCE_ADMIN_URL:?REFERENCE_ADMIN_URL must point at a server for the reference database}"
PG_IMAGE="${PG_IMAGE:-postgres:16}"
"$(dirname "$0")/pull-image.sh" "$PG_IMAGE"
MIGRATIONS="${MIGRATIONS:-apps/api/prisma/migrations}"
WORK="$(mktemp -d)"
REFERENCE_DB="drill_reference_$$"
REFERENCE_URL="$(node -e 'const u = new URL(process.argv[1]); u.pathname = "/" + process.argv[2]; console.log(u.href)' "$REFERENCE_ADMIN_URL" "$REFERENCE_DB")"

pg() { docker run --rm -i --network host "$PG_IMAGE" "$@"; }
sql() { pg psql "$1" -v ON_ERROR_STOP=1 -At -q -c "$2"; }

cleanup() {
  pg psql "$REFERENCE_ADMIN_URL" -q -c "DROP DATABASE IF EXISTS \"$REFERENCE_DB\"" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "drill: migration history of the restored database"
sql "$RESTORED_URL" "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name" > "$WORK/applied.txt"
[[ -s "$WORK/applied.txt" ]] || { echo "drill: the restored database has no applied migrations; this is not a SteuerEule database." >&2; exit 1; }
missing=""
while read -r name; do
  [[ -f "$MIGRATIONS/$name/migration.sql" ]] || missing="$missing $name"
done < "$WORK/applied.txt"
if [[ -n "$missing" ]]; then
  echo "drill: migrations applied in the backup but not in this checkout:$missing — run the drill from the commit that is deployed." >&2
  exit 1
fi
pending=$(comm -13 "$WORK/applied.txt" <(find "$MIGRATIONS" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; | sort) | wc -l | tr -d ' ')
echo "drill: $(wc -l < "$WORK/applied.txt" | tr -d ' ') migrations applied in the backup, $pending newer ones in this checkout (not part of the comparison)"

echo "drill: reference database from the same migrations"
sql "$REFERENCE_ADMIN_URL" "CREATE DATABASE \"$REFERENCE_DB\""
while read -r name; do
  pg psql "$REFERENCE_URL" -v ON_ERROR_STOP=1 -q < "$MIGRATIONS/$name/migration.sql" >/dev/null
done < "$WORK/applied.txt"

# One line per catalog entry, sorted, so a diff names what differs. System schemas and Prisma's own table are left out.
read -r -d '' CATALOG <<'SQL' || true
WITH user_schemas AS (
  SELECT oid, nspname FROM pg_namespace
  WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND nspname NOT LIKE 'pg_temp%' AND nspname NOT LIKE 'pg_toast_temp%'
)
SELECT line FROM (
  SELECT format('column %s.%s.%s %s null=%s default=%s', c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable, coalesce(c.column_default, '-')) AS line
    FROM information_schema.columns c JOIN user_schemas s ON s.nspname = c.table_schema WHERE c.table_name <> '_prisma_migrations'
  UNION ALL
  SELECT format('rls %s.%s enabled=%s forced=%s', s.nspname, t.relname, t.relrowsecurity, t.relforcerowsecurity)
    FROM pg_class t JOIN user_schemas s ON s.oid = t.relnamespace WHERE t.relkind IN ('r', 'p') AND t.relname <> '_prisma_migrations'
  UNION ALL
  SELECT format('policy %s.%s %s %s roles=%s using=%s check=%s', p.schemaname, p.tablename, p.policyname, p.cmd, p.roles::text, coalesce(p.qual, '-'), coalesce(p.with_check, '-'))
    FROM pg_policies p
  UNION ALL
  SELECT format('trigger %s.%s %s enabled=%s %s', s.nspname, t.relname, g.tgname, g.tgenabled, pg_get_triggerdef(g.oid))
    FROM pg_trigger g JOIN pg_class t ON t.oid = g.tgrelid JOIN user_schemas s ON s.oid = t.relnamespace WHERE NOT g.tgisinternal
  UNION ALL
  SELECT format('function %s.%s(%s) %s', s.nspname, f.proname, pg_get_function_identity_arguments(f.oid), md5(f.prosrc))
    FROM pg_proc f JOIN user_schemas s ON s.oid = f.pronamespace
    WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = f.oid AND d.deptype = 'e')
  UNION ALL
  SELECT format('index %s', i.indexdef) FROM pg_indexes i JOIN user_schemas s ON s.nspname = i.schemaname WHERE i.tablename <> '_prisma_migrations'
) catalog ORDER BY line
SQL

echo "drill: compare the catalogs"
sql "$RESTORED_URL" "$CATALOG" > "$WORK/restored.txt"
sql "$REFERENCE_URL" "$CATALOG" > "$WORK/reference.txt"
[[ -s "$WORK/reference.txt" ]] || { echo "drill: the reference catalog is empty." >&2; exit 1; }
if ! diff "$WORK/reference.txt" "$WORK/restored.txt" > "$WORK/catalog.diff"; then
  echo "drill: the restored database differs from its migrations (< reference, > restored):" >&2
  head -n 60 "$WORK/catalog.diff" >&2
  exit 1
fi

TRIGGERS=$(sql "$RESTORED_URL" "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%append_only'")
[[ "$TRIGGERS" -gt 0 ]] || { echo "drill: the append-only triggers are missing in the restored database." >&2; exit 1; }

# A restore of an empty or wrong backup would otherwise compare equal: the schema alone says nothing about the data.
# reltuples after ANALYZE counts rows without row-level security (the owner login sees no rows of a FORCEd table).
MIN_ACCOUNTS="${MIN_ACCOUNTS:-1}"
sql "$RESTORED_URL" "ANALYZE" >/dev/null
ACCOUNTS=$(sql "$RESTORED_URL" "SELECT greatest(reltuples, 0)::bigint FROM pg_class WHERE oid = 'public.\"User\"'::regclass")
if [[ "$ACCOUNTS" -lt "$MIN_ACCOUNTS" ]]; then
  echo "drill: the restored database holds about $ACCOUNTS accounts, fewer than MIN_ACCOUNTS=$MIN_ACCOUNTS: an empty or wrong backup." >&2
  exit 1
fi

echo "drill: rows per table in the restored database"
# reltuples is the planner's estimate after ANALYZE; exact counts per table would scan every table of production size.
sql "$RESTORED_URL" "SELECT format('%s.%s %s', n.nspname, c.relname, greatest(c.reltuples, 0)::bigint) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1" | tee "$WORK/rows.txt"

echo "drill: $(wc -l < "$WORK/reference.txt" | tr -d ' ') catalog entries identical, $TRIGGERS append-only triggers, about $ACCOUNTS accounts, history of $(wc -l < "$WORK/applied.txt" | tr -d ' ') migrations."
