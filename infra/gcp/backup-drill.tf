# ── Backup drill (.github/workflows/backup-drill.yml, docs/sre/incident-runbook.html "Backup drill") ───────────
# Off until enable_backup_drill = true: the identity below can restore any backup of this project into a new
# instance, so it exists only where the operator wants the drill. Only the workflow backup-drill.yml can impersonate it
# (the token's job_workflow_ref, mapped to attribute.workflow in main.tf).
# The drill restores the latest backup of the tax-data instance into a throwaway instance steuereule-drill-<run>,
# compares it with the migrations of the repository and deletes it. It runs as its own service account, so the
# deployer keeps no permission to create or delete instances. Everything that changes or deletes an instance is
# bound with an IAM condition on the name prefix steuereule-drill-: the drill cannot alter, restore over or delete
# the real instances. Reading backups and instances, and creating an instance, cannot be narrowed by name, because
# the name of the instance to create is only known in the request.
locals {
  drill_instance_prefix = "projects/${var.project_id}/instances/steuereule-drill-"
}

resource "google_service_account" "backup_drill" {
  count        = var.enable_backup_drill ? 1 : 0
  account_id   = "steuereule-backup-drill"
  display_name = "Steuereule backup drill (throwaway restore instances only)"
}

resource "google_project_iam_custom_role" "backup_drill_read" {
  count       = var.enable_backup_drill ? 1 : 0
  role_id     = "steuereuleBackupDrillRead"
  title       = "Steuereule backup drill: read and create"
  description = "List backups and instances, read operations, create the throwaway instance of a backup drill."
  permissions = [
    "cloudsql.backupRuns.get",
    "cloudsql.backupRuns.list",
    "cloudsql.instances.get",
    "cloudsql.instances.list",
    "cloudsql.instances.create",
  ]
}

resource "google_project_iam_custom_role" "backup_drill_own" {
  count       = var.enable_backup_drill ? 1 : 0
  role_id     = "steuereuleBackupDrillOwn"
  title       = "Steuereule backup drill: own the throwaway instance"
  description = "Restore into, connect to, set a login password on and delete an instance named steuereule-drill-*."
  permissions = [
    "cloudsql.instances.connect",
    "cloudsql.instances.delete",
    "cloudsql.instances.get",
    "cloudsql.instances.restoreBackup",
    "cloudsql.instances.update",
    "cloudsql.users.list",
    "cloudsql.users.update",
  ]
}

resource "google_project_iam_member" "backup_drill_read" {
  count   = var.enable_backup_drill ? 1 : 0
  project = var.project_id
  role    = google_project_iam_custom_role.backup_drill_read[0].id
  member  = "serviceAccount:${google_service_account.backup_drill[0].email}"
}

resource "google_project_iam_member" "backup_drill_own" {
  count   = var.enable_backup_drill ? 1 : 0
  project = var.project_id
  role    = google_project_iam_custom_role.backup_drill_own[0].id
  member  = "serviceAccount:${google_service_account.backup_drill[0].email}"
  condition {
    title       = "throwaway drill instances only"
    description = "Instances whose name starts with steuereule-drill-"
    expression  = "resource.name.startsWith(\"${local.drill_instance_prefix}\")"
  }
}

# No permission on the real instances beyond reading their backups and settings: restoreBackup is granted for the
# drill instances only, so the drill cannot restore a backup over the real tax-data instance.

resource "google_service_account_iam_member" "github_impersonates_backup_drill" {
  count              = var.enable_backup_drill ? 1 : 0
  service_account_id = google_service_account.backup_drill[0].name
  role               = "roles/iam.workloadIdentityUser"
  # Only the drill workflow; the provider already admits only this repository (attribute_condition in main.tf).
  member = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.workflow/backup-drill.yml"
}
