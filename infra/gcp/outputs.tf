output "workload_identity_provider" {
  description = "GitHub repo variable GCP_WIF_PROVIDER."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "deployer_service_account" {
  description = "GitHub repo variable GCP_DEPLOYER_SA."
  value       = google_service_account.deployer.email
}

output "api_runtime_service_account" {
  description = "GitHub repo variable GCP_RUNTIME_SA."
  value       = google_service_account.api_runtime.email
}

output "migrate_service_account" {
  description = "GitHub repo variable GCP_MIGRATE_SA: the migrate job's account, the only one that reads MIGRATE_DATABASE_URL."
  value       = google_service_account.migrate.email
}

output "web_runtime_service_account" {
  description = "GitHub repo variable GCP_WEB_SA."
  value       = google_service_account.web_runtime.email
}

output "sql_connection_name" {
  description = "GitHub repo variable GCP_SQL_INSTANCE; also the socket path in DATABASE_URL."
  value       = google_sql_database_instance.postgres.connection_name
}

output "image_registry" {
  description = "Registry prefix for the API and web images."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
}

output "receipt_bucket" {
  description = "GitHub environment variable GCP_RECEIPT_BUCKET: the bucket of the encrypted receipt files (ADR-0123), RECEIPT_STORAGE_BUCKET of the API."
  value       = google_storage_bucket.receipts.name
}

output "keystore_sql_connection_name" {
  value       = google_sql_database_instance.keystore.connection_name
  description = "GitHub repo variable GCP_KEYSTORE_SQL_INSTANCE; also the socket path in KEYSTORE_DATABASE_URL (ADR-0059)."
}

output "redis_host" {
  description = "Private address of the Redis instance; empty while enable_redis is false."
  value       = var.enable_redis ? google_redis_instance.runs[0].host : ""
}

output "redis_tls_ca_secret" {
  description = "Secret Manager secret that holds the Redis server CA (env REDIS_TLS_CA of the API); empty while enable_redis is false."
  value       = var.enable_redis ? google_secret_manager_secret.app["REDIS_TLS_CA"].secret_id : ""
}

output "vpc_network" {
  description = "GitHub variable GCP_VPC_NETWORK: the network Cloud Run joins to reach Cloud SQL and Redis."
  value       = data.google_compute_network.vpc.name
}

output "vpc_subnet" {
  description = "GitHub variable GCP_VPC_SUBNET: the subnet for Direct VPC egress."
  value       = var.vpc_subnet
}

output "edge_ip_address" {
  description = "Address of the load balancer: the A record of api.<domain>, www.<domain> and the bare domain once the edge is on. Empty while enable_edge is false."
  value       = var.enable_edge ? google_compute_global_address.edge[0].address : ""
}

output "run_ingress" {
  description = "GitHub variable GCP_RUN_INGRESS once the DNS points at the load balancer: internal-and-cloud-load-balancing, so *.run.app cannot bypass Cloud Armor. all while enable_edge is false."
  value       = var.enable_edge ? "internal-and-cloud-load-balancing" : "all"
}

output "vpc_egress" {
  description = "GitHub variable GCP_VPC_EGRESS: all-traffic while the egress allowlist is on, so every connection meets the firewall policy; private-ranges-only otherwise."
  value       = var.enable_egress_allowlist ? "all-traffic" : "private-ranges-only"
}

output "reminder_scheduler_service_account" {
  description = "GitHub environment variable GCP_REMINDER_SCHEDULER_SA: the account whose OIDC token starts the reminder run (ADR-0118). Empty while enable_reminders is false."
  value       = var.enable_reminders ? google_service_account.reminder_scheduler[0].email : ""
}

output "backup_drill_service_account" {
  description = "GitHub environment variable GCP_BACKUP_DRILL_SA: the account the Backup drill workflow impersonates. Empty while enable_backup_drill is false."
  value       = var.enable_backup_drill ? google_service_account.backup_drill[0].email : ""
}

output "edge_dns_authorization_records" {
  description = "CNAME records that let Certificate Manager validate the three domains before any traffic moves (create them first). Empty while enable_edge is false."
  value       = { for k, a in google_certificate_manager_dns_authorization.edge : a.domain => a.dns_resource_record[0] }
}

# The external Application Load Balancer appends "CLIENT_IP,LOAD_BALANCER_IP" to X-Forwarded-For, LOAD_BALANCER_IP being
# the forwarding rule's address (https://cloud.google.com/load-balancing/docs/https, section X-Forwarded-For header);
# Cloud Run's front end is the peer in 169.254.0.0/16. Both must be trusted, or every user shares one rate-limit
# bucket. Check on staging with one request (the API logs the address it resolved) before relying on it.
output "trusted_proxies" {
  description = "Value for the GitHub variable TRUSTED_PROXIES: 169.254.0.0/16 while the edge is off; with the edge, also the load balancer's address. Set it before the A records move."
  value       = var.enable_edge ? "169.254.0.0/16,${google_compute_global_address.edge[0].address}/32" : "169.254.0.0/16"
}
