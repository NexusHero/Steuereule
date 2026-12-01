# Alerting with Google Cloud Monitoring only: no third-party tool. Every resource below is skipped
# while alert_email is empty. What each alert means and what to check first:
# docs/sre/incident-runbook.md.
locals {
  alerts_enabled = var.alert_email != ""
  api_service    = "steuereule-api" # created by .github/workflows/deploy.yml, not by this stack
  run_filter     = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.api_service}\""
  alert_channels = local.alerts_enabled ? [google_monitoring_notification_channel.email[0].id] : []
}

resource "google_monitoring_notification_channel" "email" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "Steuereule ${var.environment} alerts"
  type         = "email"
  labels = {
    email_address = var.alert_email
  }

  depends_on = [google_project_service.enabled]
}

# ── Availability ────────────────────────────────────────────────────────────────────────────
resource "google_monitoring_uptime_check_config" "api_live" {
  count        = local.alerts_enabled && var.api_hostname != "" ? 1 : 0
  display_name = "API liveness (${var.environment})"
  period       = "60s"
  timeout      = "10s"

  http_check {
    path           = "/v1/health/live"
    port           = 443
    use_ssl        = true
    validate_ssl   = true
    request_method = "GET"
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.api_hostname
    }
  }

  depends_on = [google_project_service.enabled]
}

resource "google_monitoring_alert_policy" "api_down" {
  count        = length(google_monitoring_uptime_check_config.api_live)
  display_name = "API down: /v1/health/live fails (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Uptime check fails from every location"
    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND metric.label.check_id=\"${google_monitoring_uptime_check_config.api_live[0].uptime_check_id}\" AND resource.type=\"uptime_url\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "180s"
      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "The API does not answer /v1/health/live. First steps: docs/sre/incident-runbook.md, section API down."
  }
}

# ── Errors ──────────────────────────────────────────────────────────────────────────────────
resource "google_monitoring_alert_policy" "api_5xx" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "API: more than 5 percent 5xx responses (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "5xx share of requests over 5 minutes"
    condition_threshold {
      filter             = "metric.type=\"run.googleapis.com/request_count\" AND ${local.run_filter} AND metric.labels.response_code_class=\"5xx\""
      denominator_filter = "metric.type=\"run.googleapis.com/request_count\" AND ${local.run_filter}"
      comparison         = "COMPARISON_GT"
      threshold_value    = 0.05
      duration           = "300s"
      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_RATE"
        cross_series_reducer = "REDUCE_SUM"
      }
      denominator_aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_RATE"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "More than 5 percent of API requests end in 5xx. First steps: docs/sre/incident-runbook.md, section 5xx ratio."
  }
}

# Cloud Run writes these system log lines when an instance is killed or exits.
resource "google_logging_metric" "api_container_crash" {
  count  = local.alerts_enabled ? 1 : 0
  name   = "api_container_crash"
  filter = "${local.run_filter} AND (textPayload:\"Memory limit of\" OR textPayload:\"Container terminated on signal\" OR textPayload:\"Container called exit\")"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }

  depends_on = [google_project_service.enabled]
}

resource "google_monitoring_alert_policy" "api_container_crash" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "API: container crashed or ran out of memory (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Container killed or exited"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.api_container_crash[0].name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = local.alert_channels
  alert_strategy {
    auto_close = "3600s"
  }
  documentation {
    mime_type = "text/markdown"
    content   = "A Cloud Run instance of the API was killed (often the 2 GiB memory limit during a PDF render) or exited. First steps: docs/sre/incident-runbook.md, section Container crash."
  }
}

# The API logs unhandled request errors through the Nest logger (class ExceptionsHandler, or
# "Unhandled error in better-auth request handler") to stderr, which Cloud Run records as ERROR.
# The filter matches both the plain-text form (textPayload) and the structured form (jsonPayload.message)
# that Cloud Error Reporting groups, so the switch to structured logging does not blind this alert.
resource "google_logging_metric" "api_unhandled_error" {
  count  = local.alerts_enabled ? 1 : 0
  name   = "api_unhandled_error"
  filter = "${local.run_filter} AND severity>=ERROR AND (textPayload:\"ExceptionsHandler\" OR textPayload:\"Unhandled error\" OR jsonPayload.message:\"ExceptionsHandler\" OR jsonPayload.message:\"Unhandled error\")"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }

  depends_on = [google_project_service.enabled]
}

resource "google_monitoring_alert_policy" "api_unhandled_error" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "API: unhandled errors (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Three or more unhandled errors in 5 minutes"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.api_unhandled_error[0].name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 2
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = local.alert_channels
  alert_strategy {
    auto_close = "3600s"
  }
  documentation {
    mime_type = "text/markdown"
    content   = "The API logged unhandled errors. First steps: docs/sre/incident-runbook.md, section Unhandled errors."
  }
}

# ── Database ────────────────────────────────────────────────────────────────────────────────
resource "google_monitoring_alert_policy" "sql_disk" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "Cloud SQL: disk above 80 percent (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Disk utilisation"
    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/disk/utilization\" AND resource.type=\"cloudsql_database\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "300s"
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "A Cloud SQL disk is above 80 percent. The tax-data instance autoresizes, the keystore instance does not. First steps: docs/sre/incident-runbook.md, section Cloud SQL."
  }
}

resource "google_monitoring_alert_policy" "sql_cpu" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "Cloud SQL: CPU above 80 percent (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "CPU utilisation over 15 minutes"
    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/cpu/utilization\" AND resource.type=\"cloudsql_database\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "900s"
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "A Cloud SQL instance has run above 80 percent CPU for 15 minutes. First steps: docs/sre/incident-runbook.md, section Cloud SQL."
  }
}

# ── Security (finding 17, threat model §5) ──────────────────────────────────────────────────
resource "google_monitoring_alert_policy" "api_rate_limit_wave" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "API: wave of 429 rate-limit refusals (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "More than 50 rate-limit refusals (429) in 5 minutes"
    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/request_count\" AND ${local.run_filter} AND metric.labels.response_code=\"429\""
      comparison      = "COMPARISON_GT"
      threshold_value = 50
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "More than 50 API requests were refused with 429 in 5 minutes. First steps: docs/sre/incident-runbook.html, section Security: rate-limit wave."
  }
}

# Refused sign-ins (401 on /api/auth/sign-in*) and forbidden requests (403: OriginCsrfGuard, MCP scope). Not every
# 401: an expired or missing session (401 SESSION_EXPIRED on /v1/*) is ordinary traffic and would cause false alarms,
# which is why this counts request logs instead of Cloud Run's request_count by response code.
resource "google_logging_metric" "api_auth_refusals" {
  count  = local.alerts_enabled ? 1 : 0
  name   = "api_auth_refusals"
  filter = "${local.run_filter} AND ((httpRequest.status=401 AND httpRequest.requestUrl:\"/api/auth/sign-in\") OR httpRequest.status=403)"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }

  depends_on = [google_project_service.enabled]
}

resource "google_monitoring_alert_policy" "api_auth_refusal_wave" {
  count        = local.alerts_enabled ? 1 : 0
  display_name = "API: wave of refused sign-ins or CSRF/forbidden requests (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "More than 30 refused sign-ins (401) or forbidden requests (403) in 5 minutes"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.api_auth_refusals[0].name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 30
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = local.alert_channels
  alert_strategy {
    auto_close = "3600s"
  }
  documentation {
    mime_type = "text/markdown"
    content   = "More than 30 sign-ins were refused (401) or API requests forbidden (403) in 5 minutes; expired sessions are not counted. First steps: docs/sre/incident-runbook.html, section Security: wave of refused sign-ins or CSRF/forbidden requests."
  }
}

# ── Service level objectives (docs/sre/reliability-spec.html, section 1) ─────────────────────────────────────
# The three targets as Cloud Monitoring SLOs on a custom service, each with two burn-rate alerts (Google SRE
# workbook, multiwindow): "fast" when the error budget burns 14.4 times faster than allowed over both 1 hour and
# 5 minutes (2 % of the month's budget in one hour), "slow" when it burns 6 times faster over both 6 hours and
# 30 minutes (5 % in six hours). Both windows must exceed the threshold, so a short spike that is already over
# does not fire. Runbook: docs/sre/incident-runbook.html, sections "SLO burn rate".
locals {
  burn_rate_alerts = {
    fast = { long = "3600s", short = "300s", threshold = 14.4, label = "fast (2 % of the 30-day budget in 1 hour)" }
    slow = { long = "21600s", short = "1800s", threshold = 6, label = "slow (5 % of the 30-day budget in 6 hours)" }
  }
  # Cloud Run request logs carry the latency as a string such as "0.123456s".
  latency_extractor = "REGEXP_EXTRACT(httpRequest.latency, \"([0-9.]+)s\")"
  request_log       = "${local.run_filter} AND log_id(\"run.googleapis.com/requests\")"
}

resource "google_monitoring_custom_service" "api" {
  count        = local.alerts_enabled ? 1 : 0
  service_id   = "steuereule-api"
  display_name = "SteuerEule API (${var.environment})"

  depends_on = [google_project_service.enabled]
}

# Latency of single routes: Cloud Run's own request_latencies metric covers the whole service, so the two routes of
# the latency targets get log-based distribution metrics from the request log.
resource "google_logging_metric" "cockpit_latency" {
  count           = local.alerts_enabled ? 1 : 0
  name            = "api_cockpit_latency"
  filter          = "${local.request_log} AND httpRequest.requestMethod=\"GET\" AND httpRequest.requestUrl=~\"/v1/steuerjahre/[0-9]{4}/cockpit(\\\\?|$)\" AND httpRequest.status<500"
  value_extractor = local.latency_extractor

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "s"
  }
  bucket_options {
    explicit_buckets {
      bounds = [0.025, 0.05, 0.075, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.5, 1, 2]
    }
  }
}

# The synchronous printout, GET /v1/steuerjahre/:jahr/ausdruck: request to finished PDF in one round trip.
# The asynchronous job path (POST …/ausdruck/async) is not covered; its end is not an HTTP request.
resource "google_logging_metric" "printout_latency" {
  count           = local.alerts_enabled ? 1 : 0
  name            = "api_printout_latency"
  filter          = "${local.request_log} AND httpRequest.requestMethod=\"GET\" AND httpRequest.requestUrl=~\"/v1/steuerjahre/[0-9]{4}/ausdruck(\\\\?|$)\" AND httpRequest.status<500"
  value_extractor = local.latency_extractor

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "s"
  }
  bucket_options {
    explicit_buckets {
      bounds = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 20]
    }
  }
}

# Availability 99.9 %: requests without a 5xx, of all requests that are not a client error (4xx).
resource "google_monitoring_slo" "availability" {
  count        = local.alerts_enabled ? 1 : 0
  service      = google_monitoring_custom_service.api[0].service_id
  slo_id       = "availability"
  display_name = "API availability 99.9 % (30 days)"
  goal         = 0.999

  rolling_period_days = 30

  request_based_sli {
    good_total_ratio {
      bad_service_filter   = "metric.type=\"run.googleapis.com/request_count\" AND ${local.run_filter} AND metric.labels.response_code_class=\"5xx\""
      total_service_filter = "metric.type=\"run.googleapis.com/request_count\" AND ${local.run_filter} AND metric.labels.response_code_class!=\"4xx\""
    }
  }
}

# The latency targets as "share of requests at or under the bound": p95 ≤ x means 95 % of requests ≤ x.
locals {
  latency_slos = local.alerts_enabled ? {
    cockpit-p95  = { metric = "api_cockpit_latency", max = 0.12, goal = 0.95, name = "Cockpit read p95 ≤ 120 ms (30 days)" }
    cockpit-p99  = { metric = "api_cockpit_latency", max = 0.25, goal = 0.99, name = "Cockpit read p99 ≤ 250 ms (30 days)" }
    printout-p95 = { metric = "api_printout_latency", max = 3.5, goal = 0.95, name = "Printed return p95 ≤ 3.5 s (30 days)" }
    printout-p99 = { metric = "api_printout_latency", max = 6, goal = 0.99, name = "Printed return p99 ≤ 6 s (30 days)" }
  } : {}
}

resource "google_monitoring_slo" "latency" {
  for_each     = local.latency_slos
  service      = google_monitoring_custom_service.api[0].service_id
  slo_id       = each.key
  display_name = each.value.name
  goal         = each.value.goal

  rolling_period_days = 30

  request_based_sli {
    distribution_cut {
      distribution_filter = "metric.type=\"logging.googleapis.com/user/${each.value.metric}\" AND resource.type=\"cloud_run_revision\""
      range {
        max = each.value.max
      }
    }
  }

  depends_on = [google_logging_metric.cockpit_latency, google_logging_metric.printout_latency]
}

locals {
  slo_names = merge(
    local.alerts_enabled ? { availability = google_monitoring_slo.availability[0].name } : {},
    { for key, slo in google_monitoring_slo.latency : key => slo.name },
  )
  slo_burn_alerts = {
    for pair in setproduct(keys(local.slo_names), keys(local.burn_rate_alerts)) :
    "${pair[0]}-${pair[1]}" => { slo = pair[0], speed = pair[1] }
  }
}

resource "google_monitoring_alert_policy" "slo_burn_rate" {
  for_each     = local.slo_burn_alerts
  display_name = "SLO ${each.value.slo}: error budget burning ${local.burn_rate_alerts[each.value.speed].label} (${var.environment})"
  combiner     = "AND"

  conditions {
    display_name = "Burn rate over ${local.burn_rate_alerts[each.value.speed].long}"
    condition_threshold {
      filter          = "select_slo_burn_rate(\"${local.slo_names[each.value.slo]}\", \"${local.burn_rate_alerts[each.value.speed].long}\")"
      comparison      = "COMPARISON_GT"
      threshold_value = local.burn_rate_alerts[each.value.speed].threshold
      duration        = "0s"
    }
  }
  conditions {
    display_name = "Burn rate over ${local.burn_rate_alerts[each.value.speed].short}"
    condition_threshold {
      filter          = "select_slo_burn_rate(\"${local.slo_names[each.value.slo]}\", \"${local.burn_rate_alerts[each.value.speed].short}\")"
      comparison      = "COMPARISON_GT"
      threshold_value = local.burn_rate_alerts[each.value.speed].threshold
      duration        = "0s"
    }
  }

  notification_channels = local.alert_channels
  documentation {
    mime_type = "text/markdown"
    content   = "The SLO ${each.value.slo} uses its 30-day error budget ${local.burn_rate_alerts[each.value.speed].threshold} times faster than allowed. First steps: docs/sre/incident-runbook.html, section SLO burn rate (${each.value.speed})."
  }
}
