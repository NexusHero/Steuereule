variable "environment" {
  description = "Which environment this stack is: staging or production. \"beta\" is the first stack, kept under its original resource names; it serves as staging. Use a separate GCP project and a separate state prefix per environment (infra/README.md)."
  type        = string
  validation {
    condition     = contains(["beta", "staging", "production"], var.environment)
    error_message = "environment must be beta, staging or production."
  }
}

variable "github_environments" {
  description = "GitHub environments whose jobs may deploy into this project (checked against the OIDC claim). Staging: [\"staging\"]; production: [\"production\"]. Add \"beta\" while the old workflow may still run."
  type        = list(string)
  default     = ["staging"]
}

variable "image_readers" {
  description = "IAM members that may pull from this stack's image repository, for example [\"serviceAccount:steuereule-deployer@<production project>.iam.gserviceaccount.com\"]. Set it in the staging stack to admit the production deployer, which promotes the API image staging ran (ADR-0113). Leave empty in the production stack."
  type        = list(string)
  default     = []
}

variable "alert_email" {
  description = "Address that receives the monitoring alerts. Empty: no alerting resources are created."
  type        = string
  default     = ""
}

variable "api_hostname" {
  description = "Public hostname of the API (for example api.example.org) for the uptime check. Empty: no uptime check."
  type        = string
  default     = ""
}

variable "project_id" {
  description = "GCP project that hosts this environment."
  type        = string
}

variable "region" {
  description = "Region for Cloud Run, Cloud SQL and Artifact Registry (ADR-0053: domain mappings need europe-west4)."
  type        = string
  default     = "europe-west4"
}

variable "github_repository" {
  description = "The only repository allowed to deploy, as owner/name."
  type        = string
  default     = "NexusHero/Steuereule"
}

variable "billing_account_id" {
  description = "Billing account the budget alert is attached to."
  type        = string
}

variable "monthly_budget_eur" {
  description = "Monthly budget; alerts fire at 50, 90 and 100 percent."
  type        = number
  default     = 60
}

variable "db_tier" {
  description = "Cloud SQL machine tier. Unset: db-f1-micro (shared core, no SLA) for beta and staging, db-custom-1-3840 (1 dedicated vCPU, 3.75 GB) for production."
  type        = string
  default     = null
}

variable "db_high_availability" {
  description = "Run both Cloud SQL instances regional (standby in a second zone, automatic failover). Unset: on for production only. Doubles the instance price; needs a dedicated-core tier."
  type        = bool
  default     = null
}

variable "db_keep_public_ipv4" {
  description = "Transition only: keep the public IPv4 of the Cloud SQL instances next to the private one while moving an existing stack (infra/README.md). Leave false; a new stack never needs it."
  type        = bool
  default     = false
}

variable "enable_redis" {
  description = "Create a Memorystore instance (AUTH + TLS) for the owl's answer runs and the rate limiter, and store its URL and CA in the secrets REDIS_URL and REDIS_TLS_CA. Costs roughly 35 EUR a month per environment."
  type        = bool
  default     = true
}

variable "vpc_network" {
  description = "VPC of the stack: Cloud SQL (private services access) and Redis live in it. The API service and the migrate job reach both through Direct VPC egress (GitHub variables GCP_VPC_NETWORK and GCP_VPC_SUBNET, set from the outputs). The network must already exist."
  type        = string
  default     = "default"
}

variable "vpc_subnet" {
  description = "Subnet of vpc_network in var.region that Direct VPC egress uses (it consumes one address per Cloud Run instance). Only passed on through the output vpc_subnet."
  type        = string
  default     = "default"
}

# ── Edge (edge.tf) ─────────────────────────────────────────────────────────────────────────────
variable "enable_edge" {
  description = "Put an external Application Load Balancer with the Cloud Armor policy (OWASP CRS WAF rules, rate-based bans, Adaptive Protection) in front of the three Cloud Run services. Needs app_domain. Switching DNS over is a manual step (infra/README.md, Edge)."
  type        = bool
  default     = false
}

variable "app_domain" {
  description = "The domain of the deployment (GitHub variable APP_DOMAIN): www.<domain> is the app, api.<domain> the API, the bare domain the website. Read only while enable_edge is true."
  type        = string
  default     = ""
  validation {
    condition     = var.app_domain == "" || can(regex("^([a-z0-9-]+\\.)+[a-z]{2,}$", var.app_domain))
    error_message = "app_domain must be a bare domain such as example.org (no scheme, no www.)."
  }
}

variable "waf_preview" {
  description = "Run the preconfigured WAF rules in preview: matches are logged, not blocked. Set false after reading the Cloud Armor logs for false positives. The rate-based bans have their own switch, rate_limit_preview."
  type        = bool
  default     = true
}

variable "rate_limit_preview" {
  description = "Run the rate-based bans in preview: an address over the limit is logged, not banned. Set false after reading the Cloud Armor logs for offices or carriers that share one address."
  type        = bool
  default     = true
}

variable "auth_rate_limit_per_minute" {
  description = "Requests a minute one client address may send to the credential endpoints of /api/auth/ (sign-in, sign-up, password reset, second-factor checks) before Cloud Armor bans it for 10 minutes."
  type        = number
  default     = 60
}

variable "site_rate_limit_per_minute" {
  description = "Requests a minute one client address may send to any path before Cloud Armor bans it for 10 minutes."
  type        = number
  default     = 1200
}

# ── Egress allowlist (egress.tf) ───────────────────────────────────────────────────────────────
variable "enable_egress_allowlist" {
  description = "Create Cloud NAT and a network firewall policy that lets the Cloud Run egress reach only the private ranges and egress_allowed_fqdns. Takes effect once the GitHub variable GCP_VPC_EGRESS is all-traffic (output vpc_egress)."
  type        = bool
  default     = false
}

variable "egress_allowed_fqdns" {
  description = "Hosts the API may reach on port 443 while the egress allowlist is on. Default: what apps/api/src calls (mail, payment, breached-password check, sign-in providers, AI providers, the Cloud SQL Admin API of the built-in connector, Cloud Storage for the receipt files, the ClamAV signature updates of the sidecar). Remove the AI providers that are not configured."
  type        = list(string)
  default = [
    "api.brevo.com",
    "api.stripe.com",
    "api.pwnedpasswords.com",
    "oauth2.googleapis.com",
    "www.googleapis.com",
    "openidconnect.googleapis.com",
    "appleid.apple.com",
    "generativelanguage.googleapis.com",
    "api.anthropic.com",
    "api.openai.com",
    "api.mistral.ai",
    "sqladmin.googleapis.com",
    # The receipt bucket (receipts.tf, ADR-0123), through the Cloud Storage JSON API.
    "storage.googleapis.com",
    # freshclam in the clamav sidecar (ADR-0124): the ClamAV signature updates.
    "database.clamav.net",
  ]
}

variable "enable_reminders" {
  description = "Create the Cloud Scheduler job of the deadline reminders (reminders.tf, ADR-0118) and its service account. Needs app_domain. Off by default; set the GitHub environment variable GCP_REMINDER_SCHEDULER_SA from the output when it is on."
  type        = bool
  default     = false
}

variable "enable_backup_drill" {
  description = "Create the service account of the backup drill (backup-drill.tf), which may restore a backup of this project into a throwaway instance steuereule-drill-*. Off by default; set the GitHub environment variable GCP_BACKUP_DRILL_SA from the output when it is on."
  type        = bool
  default     = false
}
