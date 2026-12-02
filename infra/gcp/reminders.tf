# ── Deadline reminders (ADR-0118, apps/api/src/reminders) ─────────────────────────────────────────────────────
# Off until enable_reminders = true (needs app_domain). A Cloud Scheduler job posts to the API's reminder run every hour
# from 07:00 to 20:00 Europe/Berlin with an OIDC token of its own service account; the API accepts the call only for
# that account (GitHub variable GCP_REMINDER_SCHEDULER_SA = output reminder_scheduler_service_account, passed to the API
# as REMINDER_SCHEDULER_SERVICE_ACCOUNT) and for the audience of the run's URL on its own origin. The service is
# reached through its public origin (domain mapping or the edge load balancer), so the call meets the same ingress as
# any other. The account has no role: it exists to be named in the token. No retry: a missed hour is caught by the
# next one, and the delivery log keeps every reminder to one send.
locals {
  reminders_enabled = var.enable_reminders
  reminder_run_url  = "https://api.${var.app_domain}/internal/reminders/run"
}

resource "google_project_service" "cloud_scheduler" {
  count              = local.reminders_enabled ? 1 : 0
  service            = "cloudscheduler.googleapis.com"
  disable_on_destroy = false
}

resource "google_service_account" "reminder_scheduler" {
  count        = local.reminders_enabled ? 1 : 0
  account_id   = "steuereule-reminders"
  display_name = "Steuereule deadline reminders (Cloud Scheduler caller, no roles)"
}

resource "google_cloud_scheduler_job" "reminders" {
  count            = local.reminders_enabled ? 1 : 0
  name             = "steuereule-reminders"
  description      = "Hourly deadline reminder run (ADR-0118)"
  region           = var.region
  schedule         = "0 7-20 * * *"
  time_zone        = "Europe/Berlin"
  attempt_deadline = "120s"

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = local.reminder_run_url
    oidc_token {
      service_account_email = google_service_account.reminder_scheduler[0].email
      audience              = local.reminder_run_url
    }
  }

  depends_on = [google_project_service.cloud_scheduler]

  lifecycle {
    precondition {
      condition     = var.app_domain != ""
      error_message = "enable_reminders needs app_domain: the job calls https://api.<app_domain>/internal/reminders/run."
    }
  }
}
