#!/usr/bin/env bash
# The restore half of the backup drill (.github/workflows/backup-drill.yml): pick the backup, create a throwaway
# instance of the same version, tier and disk size as the source, restore the backup into it, set a fresh password
# on the owner login of the copy (the real instance keeps its own), and open a Cloud SQL Auth Proxy to it on
# 127.0.0.1:5433. Writes the backup, its time and the restore duration to the job summary: that duration is the
# measured restore part of the recovery time.
#
# The runner is outside the VPC, so the throwaway instance needs an address it can reach. It gets a public one with no
# authorised network and connector enforcement REQUIRED: Cloud SQL then refuses every connection that does not come
# through a Cloud SQL connector such as the Auth Proxy (IAM-checked, TLS), also with a valid password. It is deleted by
# the workflow's last step, also on failure, and an instance a cancelled run left behind is swept at the next start.
#
# Needs PROJECT_ID, REGION, SQL_INSTANCE (connection name of the tax-data instance), DRILL_INSTANCE, optionally
# REQUESTED_BACKUP, and GITHUB_ENV / GITHUB_STEP_SUMMARY of the job.
set -euo pipefail

source_instance="${SQL_INSTANCE##*:}"
gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }

if [[ -n "${REQUESTED_BACKUP:-}" ]]; then
  backup_id="$REQUESTED_BACKUP"
  backup_time="$(gc sql backups describe "$backup_id" --instance "$source_instance" --format='value(windowStartTime)')"
else
  read -r backup_id backup_time < <(gc sql backups list --instance "$source_instance" \
    --filter='status=SUCCESSFUL' --sort-by='~windowStartTime' --limit=1 --format='value(id,windowStartTime)')
fi
if [[ -z "${backup_id:-}" ]]; then
  echo "::error::No successful backup of $source_instance found."
  exit 1
fi
echo "drill: backup $backup_id of $source_instance, taken $backup_time"

read -r version tier disk edition < <(gc sql instances describe "$source_instance" \
  --format='value(databaseVersion,settings.tier,settings.dataDiskSizeGb,settings.edition)')
echo "drill: creating $DRILL_INSTANCE ($version, $tier, ${disk} GB, ${edition:-ENTERPRISE})"
gc sql instances create "$DRILL_INSTANCE" \
  --region "$REGION" --database-version "$version" --tier "$tier" --edition "${edition:-ENTERPRISE}" \
  --storage-size "${disk}GB" --availability-type zonal --no-backup --assign-ip \
  --connector-enforcement REQUIRED --authorized-networks "" \
  --labels purpose=backup-drill

started=$(date +%s)
gc sql backups restore "$backup_id" --restore-instance "$DRILL_INSTANCE" --backup-instance "$source_instance"
restore_seconds=$(( $(date +%s) - started ))
echo "drill: restore finished after ${restore_seconds} s"

# The copy carries the logins of the source with their passwords; replace the owner's on the copy only.
password="$(openssl rand -hex 24)"
echo "::add-mask::$password"
gc sql users set-password steuereule --instance "$DRILL_INSTANCE" --password "$password"
echo "DRILL_PASSWORD=$password" >> "$GITHUB_ENV"

cloud-sql-proxy --port 5433 "$PROJECT_ID:$REGION:$DRILL_INSTANCE" > /tmp/cloud-sql-proxy.log 2>&1 &
echo $! > /tmp/cloud-sql-proxy.pid
"$(dirname "$0")/pull-image.sh" postgres:16
for _ in $(seq 1 30); do
  if docker run --rm --network host postgres:16 pg_isready -h 127.0.0.1 -p 5433 -q; then break; fi
  sleep 2
done
docker run --rm --network host postgres:16 pg_isready -h 127.0.0.1 -p 5433 ||
  { echo "::error::The Auth Proxy to $DRILL_INSTANCE does not answer:"; cat /tmp/cloud-sql-proxy.log; exit 1; }

{
  echo "## Backup drill: $source_instance"
  echo "| | |"
  echo "|---|---|"
  echo "| Backup | \`$backup_id\`, taken $backup_time |"
  echo "| Restore into a new instance | ${restore_seconds} s (instance creation not included) |"
  echo "| Throwaway instance | \`$DRILL_INSTANCE\` ($tier, ${disk} GB) |"
} >> "$GITHUB_STEP_SUMMARY"
