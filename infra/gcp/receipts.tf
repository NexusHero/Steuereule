# ── Receipt files (ADR-0123) ───────────────────────────────────────────────────────────────────────────────────
# The API encrypts every receipt file per user (ADR-0059) and stores only the ciphertext here, under the key
# {userId}/{receiptId}/{write}, new for every write; the metadata stays in the table BelegDatei in Cloud SQL. The bucket holds no plaintext, and
# the keys that open it live in the keystore instance (main.tf), whose shorter backups make crypto-shredding reach
# every copy.
# The API reaches the bucket with the identity of its Cloud Run service account (Application Default Credentials):
# no key is stored anywhere. scripts/deploy/deploy-api.sh sets RECEIPT_STORAGE_DRIVER=gcs and RECEIPT_STORAGE_BUCKET
# from the GitHub environment variable GCP_RECEIPT_BUCKET (output receipt_bucket below).
#
# Recovery: soft delete keeps a deleted or overwritten object for 7 days, the same window as the point-in-time
# recovery of the tax-data instance (transaction_log_retention_days = 7 in main.tf). Versioning stays off, so there
# is no second, longer-lived copy of a deleted file. A database restore to a point in time references objects that
# existed then; an object deleted more than 7 days before the restore is gone, and the API answers 404
# BELEG_DATEI_NOT_FOUND for it (infra/README.md, Backups).
# Access is logged by Cloud Audit Logs (google_project_iam_audit_config.storage_data_access below), which Google
# recommends over the legacy usage logs this rule looks for; those would need a second bucket of their own.
# nosemgrep: terraform.gcp.security.gcp-cloud-storage-logging.gcp-cloud-storage-logging
resource "google_storage_bucket" "receipts" {
  # Bucket names are global; the project id makes it unique, like the state bucket of scripts/infra/gcp-setup.sh.
  name     = "${var.project_id}-receipts"
  location = var.region

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  # Never deleted together with its objects by `tofu destroy`: the receipts are the users' records.
  force_destroy = false

  versioning {
    enabled = false
  }

  soft_delete_policy {
    retention_duration_seconds = 604800 # 7 days
  }

  # The S3-compatible XML API can leave parts of an unfinished multipart upload behind; they are billed until removed.
  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  depends_on = [google_project_service.enabled]
}

# Read, write, delete and list objects; no permission on the bucket itself (its settings, its IAM policy).
resource "google_storage_bucket_iam_member" "api_uses_receipts" {
  bucket = google_storage_bucket.receipts.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.api_runtime.email}"
}

# Who read, wrote or deleted which receipt object: Data Access audit logs for Cloud Storage (Art. 32 DSGVO, the
# question after an incident). The setting is per project and service, so it also covers the OpenTofu state bucket of
# scripts/infra/gcp-setup.sh, whose accesses are few. The entries name the object key ({userId}/{receiptId}/{write}, no
# content) and stay in the _Default log bucket for its 30 days.
resource "google_project_iam_audit_config" "storage_data_access" {
  project = var.project_id
  service = "storage.googleapis.com"
  audit_log_config {
    log_type = "DATA_READ"
  }
  audit_log_config {
    log_type = "DATA_WRITE"
  }
}
