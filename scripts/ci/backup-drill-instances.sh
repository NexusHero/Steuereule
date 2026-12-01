#!/usr/bin/env bash
# Throwaway instances of the backup drill (.github/workflows/backup-drill.yml): `delete <name>` removes one, waiting for
# its pending operations first (Cloud SQL refuses a delete while one runs) and retrying; `sweep` removes every
# steuereule-drill-* instance a cancelled or timed-out run left behind. Each holds a full copy of the tax data, so a
# failure to delete is an error, never silence. Existence is read from a list, not from a describe error, so a
# permission or network error is not taken for "does not exist".
#
# Needs PROJECT_ID.
set -euo pipefail

gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }

exists() {
  [[ -n "$(gc sql instances list --filter="name=$1" --format='value(name)')" ]]
}

delete_one() {
  local name="$1"
  for attempt in 1 2 3 4 5; do
    exists "$name" || { echo "drill: $name is gone"; return 0; }
    for op in $(gc sql operations list --instance "$name" --filter='status!=DONE' --format='value(name)'); do
      gc sql operations wait "$op" --timeout 1800 || true
    done
    if gc sql instances delete "$name"; then
      echo "drill: deleted $name"
      return 0
    fi
    echo "drill: delete of $name refused (attempt $attempt), retrying in 30 s"
    sleep 30
  done
  echo "::error::$name could not be deleted; it holds a full copy of the tax data. Delete it by hand: gcloud sql instances delete $name --project $PROJECT_ID"
  return 1
}

case "${1:-}" in
  delete) delete_one "${2:?instance name}" ;;
  sweep)
    for name in $(gc sql instances list --filter='name~^steuereule-drill-' --format='value(name)'); do
      echo "::warning::$name was left behind by an earlier drill; deleting it."
      delete_one "$name"
    done
    ;;
  *) echo "usage: backup-drill-instances.sh delete <name> | sweep" >&2; exit 2 ;;
esac
