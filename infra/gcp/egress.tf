# ── Egress allowlist for the API and the migrate job ──────────────────────────────────────────────────────────
# Off until enable_egress_allowlist = true. Today Direct VPC egress is private-ranges-only: Cloud SQL and Redis go
# through the VPC, every other connection leaves through Cloud Run's default internet path, which no firewall
# rule sees. The allowlist needs all traffic in the VPC:
#   1. Cloud NAT gives the subnet a way out to the internet (Cloud Run instances have no external address).
#   2. A network firewall policy on the VPC allows egress to the private ranges (Cloud SQL, Redis), to the hosts in
#      egress_allowed_fqdns on port 443, and denies and logs every other egress.
#   3. The deploy sends all traffic through the VPC: GitHub variable GCP_VPC_EGRESS = all-traffic (the output
#      vpc_egress), read by scripts/deploy/deploy-api.sh and run-migrations.sh.
# FQDN objects in firewall policy rules are a Cloud NGFW Standard feature, billed per GB of inspected traffic.
# The policy applies to the whole VPC: this project's VPC carries only the Cloud Run egress (Cloud SQL and Redis
# sit in Google-managed peered networks the policy does not reach).
locals {
  egress_enabled = var.enable_egress_allowlist
}

resource "google_compute_router" "egress" {
  count   = local.egress_enabled ? 1 : 0
  name    = "steuereule-egress"
  region  = var.region
  network = data.google_compute_network.vpc.id
}

resource "google_compute_router_nat" "egress" {
  count                              = local.egress_enabled ? 1 : 0
  name                               = "steuereule-egress"
  router                             = google_compute_router.egress[0].name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"
  subnetwork {
    name                    = "projects/${var.project_id}/regions/${var.region}/subnetworks/${var.vpc_subnet}"
    source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
  }
  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}

resource "google_compute_network_firewall_policy" "egress" {
  count       = local.egress_enabled ? 1 : 0
  name        = "steuereule-egress"
  description = "Egress allowlist of the Cloud Run API and migrate job"
}

resource "google_compute_network_firewall_policy_association" "egress" {
  count             = local.egress_enabled ? 1 : 0
  name              = "steuereule-egress"
  firewall_policy   = google_compute_network_firewall_policy.egress[0].id
  attachment_target = data.google_compute_network.vpc.id
}

# Cloud SQL (private services access range) and Memorystore, and the other private ranges of the VPC.
resource "google_compute_network_firewall_policy_rule" "egress_private" {
  count           = local.egress_enabled ? 1 : 0
  firewall_policy = google_compute_network_firewall_policy.egress[0].name
  priority        = 1000
  direction       = "EGRESS"
  action          = "allow"
  description     = "Private ranges: Cloud SQL, Memorystore"
  match {
    dest_ip_ranges = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]
    layer4_configs {
      ip_protocol = "tcp"
    }
  }
}

resource "google_compute_network_firewall_policy_rule" "egress_fqdns" {
  count           = local.egress_enabled ? 1 : 0
  firewall_policy = google_compute_network_firewall_policy.egress[0].name
  priority        = 1100
  direction       = "EGRESS"
  action          = "allow"
  description     = "HTTPS to the external services the API calls"
  enable_logging  = true
  match {
    dest_fqdns = var.egress_allowed_fqdns
    layer4_configs {
      ip_protocol = "tcp"
      ports       = ["443"]
    }
  }
}

resource "google_compute_network_firewall_policy_rule" "egress_deny" {
  count           = local.egress_enabled ? 1 : 0
  firewall_policy = google_compute_network_firewall_policy.egress[0].name
  priority        = 65000
  direction       = "EGRESS"
  action          = "deny"
  description     = "Every other egress is denied and logged"
  enable_logging  = true
  match {
    dest_ip_ranges = ["0.0.0.0/0"]
    layer4_configs {
      ip_protocol = "all"
    }
  }
}
