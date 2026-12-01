# ── Edge: external Application Load Balancer with Cloud Armor in front of the Cloud Run services ──────────────
# Off until enable_edge = true. Cloud Armor attaches to the backend service of a load balancer, so the three
# services (deployed by .github/workflows/deploy.yml, not by this stack) are reached through serverless network
# endpoint groups. The policy:
#   - OWASP ModSecurity Core Rule Set rules as Cloud Armor preconfigured WAF rules (SQLi, XSS, LFI, RFI, RCE,
#     scanner detection, protocol attack, session fixation; not method enforcement, which allows only GET, HEAD,
#     POST and OPTIONS while the API uses PUT, PATCH and DELETE), in preview mode while
#     waf_preview is true: matches are logged, nothing is blocked, until the operator has read the logs for false
#     positives (tax figures and free text reach the API);
#   - a rate-based ban per client address for the whole site and a stricter one for the credential endpoints of
#     /api/auth/ (sign-in, sign-up, password reset, second-factor checks; not get-session, JWKS or the OAuth token
#     traffic), on top of the API's own Redis rate limits; in preview while rate_limit_preview is true;
#   - Adaptive Protection (layer-7 DDoS detection on the backend services).
# Volumetric layer-3/4 DDoS protection is part of every external load balancer and needs no rule.
#
# Switching over (infra/README.md, "Edge"), in this order: apply with enable_edge = true; create the CNAME records of
# the output edge_dns_authorization_records, so Certificate Manager validates the domains by DNS before any traffic
# moves; wait until the certificate is ACTIVE; set TRUSTED_PROXIES to the output trusted_proxies; point the A records
# of the three hostnames at the output edge_ip_address; then set the GitHub variable GCP_RUN_INGRESS to
# internal-and-cloud-load-balancing so *.run.app no longer bypasses the policy.
locals {
  edge_enabled = var.enable_edge
  # Service -> public hostname. Same split as the domain mappings of scripts/infra/gcp-setup.sh.
  edge_services = local.edge_enabled ? {
    api     = { service = "steuereule-api", host = "api.${var.app_domain}" }
    web     = { service = "steuereule-web", host = "www.${var.app_domain}" }
    website = { service = "steuereule-website", host = var.app_domain }
  } : {}

  # Cloud Armor preconfigured WAF rules (OWASP CRS 3.3). Priority order is evaluation order.
  waf_rules = {
    1000 = "sqli-v33-stable"
    1010 = "xss-v33-stable"
    1020 = "lfi-v33-stable"
    1030 = "rfi-v33-stable"
    1040 = "rce-v33-stable"
    1060 = "scannerdetection-v33-stable"
    1070 = "protocolattack-v33-stable"
    1080 = "sessionfixation-v33-stable"
  }
}

resource "google_compute_security_policy" "edge" {
  count       = local.edge_enabled ? 1 : 0
  name        = "steuereule-edge"
  description = "WAF (OWASP CRS), rate-based bans and Adaptive Protection in front of the Cloud Run services"
  type        = "CLOUD_ARMOR"

  # Parse JSON bodies so the WAF rules see the fields of an API request, not one opaque string.
  advanced_options_config {
    json_parsing = "STANDARD"
    log_level    = "NORMAL"
  }

  adaptive_protection_config {
    layer_7_ddos_defense_config {
      enable = true
    }
  }

  dynamic "rule" {
    for_each = local.waf_rules
    content {
      priority    = rule.key
      action      = "deny(403)"
      preview     = var.waf_preview
      description = "OWASP CRS: ${rule.value}"
      match {
        expr {
          # Sensitivity 1: the rules of paranoia level 1, the fewest false positives.
          expression = "evaluatePreconfiguredWaf('${rule.value}', {'sensitivity': 1})"
        }
      }
    }
  }

  # Sign-in, sign-up, password reset and second-factor checks: a client address that sends more than
  # auth_rate_limit_per_minute requests a minute is banned for 10 minutes (once rate_limit_preview is false).
  rule {
    priority    = 2000
    action      = "rate_based_ban"
    description = "Rate-based ban on the credential endpoints of /api/auth/"
    preview     = var.rate_limit_preview
    match {
      expr {
        # Where a password or a second-factor code is tried. get-session, JWKS, OAuth and MCP token traffic also run
        # under /api/auth/ and stay outside this rule (the site-wide rule below still covers them).
        expression = "request.path.startsWith('/api/auth/sign-in') || request.path.startsWith('/api/auth/sign-up') || request.path.startsWith('/api/auth/forget-password') || request.path.startsWith('/api/auth/request-password-reset') || request.path.startsWith('/api/auth/reset-password') || request.path.startsWith('/api/auth/two-factor/verify')"
      }
    }
    rate_limit_options {
      conform_action   = "allow"
      exceed_action    = "deny(429)"
      enforce_on_key   = "IP"
      ban_duration_sec = 600
      rate_limit_threshold {
        count        = var.auth_rate_limit_per_minute
        interval_sec = 60
      }
    }
  }

  # Everything else: a per-address ceiling well above what one person's app produces.
  rule {
    priority    = 3000
    action      = "rate_based_ban"
    description = "Rate-based ban, whole site"
    preview     = var.rate_limit_preview
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action   = "allow"
      exceed_action    = "deny(429)"
      enforce_on_key   = "IP"
      ban_duration_sec = 600
      rate_limit_threshold {
        count        = var.site_rate_limit_per_minute
        interval_sec = 60
      }
    }
  }

  rule {
    priority    = 2147483647
    action      = "allow"
    description = "Default: allow what no rule above denied"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
  }

  depends_on = [google_project_service.enabled]
}

resource "google_compute_region_network_endpoint_group" "edge" {
  for_each              = local.edge_services
  name                  = "steuereule-${each.key}-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = each.value.service
  }
}

resource "google_compute_backend_service" "edge" {
  for_each              = local.edge_services
  name                  = "steuereule-${each.key}"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.edge[0].id

  backend {
    group = google_compute_region_network_endpoint_group.edge[each.key].id
  }

  log_config {
    enable      = true
    sample_rate = 1
  }
}

resource "google_compute_global_address" "edge" {
  count = local.edge_enabled ? 1 : 0
  name  = "steuereule-edge"

  lifecycle {
    precondition {
      condition     = var.app_domain != ""
      error_message = "enable_edge needs app_domain (the GitHub variable APP_DOMAIN of this environment)."
    }
  }
}

# The certificate comes from Certificate Manager with DNS authorization: each domain is validated by a CNAME record
# (output edge_dns_authorization_records), not by traffic reaching the load balancer. So the certificate can be ACTIVE
# before the A records move, and the switch-over has no window without a valid certificate.
resource "google_project_service" "certificate_manager" {
  count              = local.edge_enabled ? 1 : 0
  service            = "certificatemanager.googleapis.com"
  disable_on_destroy = false
}

resource "google_certificate_manager_dns_authorization" "edge" {
  for_each = local.edge_services
  name     = "steuereule-${each.key}"
  domain   = each.value.host

  depends_on = [google_project_service.certificate_manager]
}

resource "google_certificate_manager_certificate" "edge" {
  count = local.edge_enabled ? 1 : 0
  name  = "steuereule-edge"
  managed {
    domains            = [for s in values(local.edge_services) : s.host]
    dns_authorizations = [for a in values(google_certificate_manager_dns_authorization.edge) : a.id]
  }
}

resource "google_certificate_manager_certificate_map" "edge" {
  count = local.edge_enabled ? 1 : 0
  name  = "steuereule-edge"

  depends_on = [google_project_service.certificate_manager]
}

resource "google_certificate_manager_certificate_map_entry" "edge" {
  for_each     = local.edge_services
  name         = "steuereule-${each.key}"
  map          = google_certificate_manager_certificate_map.edge[0].name
  hostname     = each.value.host
  certificates = [google_certificate_manager_certificate.edge[0].id]
}

resource "google_compute_url_map" "edge" {
  count           = local.edge_enabled ? 1 : 0
  name            = "steuereule-edge"
  default_service = google_compute_backend_service.edge["website"].id

  dynamic "host_rule" {
    for_each = local.edge_services
    content {
      hosts        = [host_rule.value.host]
      path_matcher = host_rule.key
    }
  }

  dynamic "path_matcher" {
    for_each = local.edge_services
    content {
      name            = path_matcher.key
      default_service = google_compute_backend_service.edge[path_matcher.key].id
    }
  }
}

resource "google_compute_target_https_proxy" "edge" {
  count           = local.edge_enabled ? 1 : 0
  name            = "steuereule-edge"
  url_map         = google_compute_url_map.edge[0].id
  certificate_map = "//certificatemanager.googleapis.com/${google_certificate_manager_certificate_map.edge[0].id}"
  ssl_policy      = google_compute_ssl_policy.edge[0].id
}

# TLS 1.2 or newer with the RESTRICTED profile: forward-secret AEAD cipher suites only (MODERN still offers CBC
# suites with SHA-1 on TLS 1.2).
resource "google_compute_ssl_policy" "edge" {
  count           = local.edge_enabled ? 1 : 0
  name            = "steuereule-edge"
  profile         = "RESTRICTED"
  min_tls_version = "TLS_1_2"
}

resource "google_compute_global_forwarding_rule" "edge_https" {
  count                 = local.edge_enabled ? 1 : 0
  name                  = "steuereule-edge-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.edge[0].id
  port_range            = "443"
  target                = google_compute_target_https_proxy.edge[0].id
}

# Port 80 answers only with a redirect to HTTPS.
resource "google_compute_url_map" "edge_redirect" {
  count = local.edge_enabled ? 1 : 0
  name  = "steuereule-edge-redirect"
  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "edge_redirect" {
  count   = local.edge_enabled ? 1 : 0
  name    = "steuereule-edge-redirect"
  url_map = google_compute_url_map.edge_redirect[0].id
}

resource "google_compute_global_forwarding_rule" "edge_http" {
  count                 = local.edge_enabled ? 1 : 0
  name                  = "steuereule-edge-http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.edge[0].id
  port_range            = "80"
  target                = google_compute_target_http_proxy.edge_redirect[0].id
}
