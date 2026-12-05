#!/usr/bin/env bash
# Deploy the API to Cloud Run.
# ADR-0064: an owl answer keeps running after its HTTP response has ended (stop, resume, a
# reader that left). `--no-cpu-throttling` keeps the CPU allocated for that; with throttling
# the run would freeze the moment the request ends. The run log and its stop signal live in the
# shared Memorystore Redis (REDIS_URL, infra/gcp/main.tf), so any instance can serve a client that
# re-attaches to or stops a run. `--session-affinity` is a best-effort preference on top: it keeps a
# client on the instance that executes its run, which saves the Redis round trip; correctness does
# not depend on it.
#
# OPS-12: --update-env-vars / --update-secrets MERGE into the service. The values below are owned by this
# workflow and rewritten on every deploy; anything an operator set by hand (AI_KILL_SWITCH, model choice,
# daily limits) survives. Remove a hand-set value with `gcloud run services update --container api --remove-env-vars`.
#
# Receipt files (ADR-0123): the GCS driver with the service account's own identity (Application Default Credentials),
# in the bucket of infra/gcp/receipts.tf; the service account has roles/storage.objectUser on that bucket only.
#
# Malware scan (ADR-0124): the service runs two containers. `api` is the ingress container (port 8080) and owns the
# env vars and secrets. `clamav` is ClamAV's clamd as a sidecar, the same image as docker-compose.yml; the API reaches
# it on 127.0.0.1:3310 inside the instance, so the plaintext file never leaves it. The sidecar loads its signatures for
# up to a minute after a cold start; the API does not wait for it (that would slow every cold start), and uploads are
# refused with 503 until clamd answers. Its startup probe gives it four minutes before the instance counts as failed.
# freshclam in the sidecar keeps the signatures current from database.clamav.net (egress_allowed_fqdns). clamd holds
# about 1.3 GiB of signatures and twice that while it reloads them, hence 3 GiB.
#
# The list is split on "|" (gcloud's ^|^ syntax): the values hold "," (TRUSTED_PROXIES), ":" and "/" (origins)
# and "@" (EMAIL_FROM), so none of those can separate them. A value that held a "|" would be cut in two and
# set a wrong value without an error, so the step refuses it first.

set -e

CLAMAV_IMAGE='docker.io/clamav/clamav:1.5.5-debian@sha256:5d5e5c417136d53eb326985c8cb7b39427e8cd70f1d8d1ab039622d80322e7cf'

for value in "$API_ORIGIN" "$WEB_ORIGIN" "$TRUSTED_PROXIES" "$EMAIL_FROM" "$REMINDER_SCHEDULER_SA" "$RECEIPT_STORAGE_BUCKET"; do
  case "$value" in *'|'*) echo "::error::A deploy value contains '|', the separator of --update-env-vars: $value"; exit 1 ;; esac
done
# Production with an existing service: the new revision gets no traffic yet; canary-api.sh tests it on its tag URL,
# gives it a share of the traffic and promotes or rolls it back. Staging and the first deploy take all traffic at once.
traffic=()
if [[ "$TARGET_ENV" == production && -n "${PREV_API_REVISION:-}" ]]; then
  traffic=(--no-traffic --tag "canary-$APP_VERSION")
fi
gcloud run deploy steuereule-api \
  --region "$REGION" \
  --service-account "$API_SA" \
  --add-cloudsql-instances "$SQL_INSTANCE,$KEYSTORE_SQL_INSTANCE" \
  --cpu-boost \
  --no-cpu-throttling --session-affinity \
  --min-instances 0 --max-instances 10 --concurrency 80 --timeout 120 \
  --network "$VPC_NETWORK" --subnet "$VPC_SUBNET" --vpc-egress "$VPC_EGRESS" \
  --ingress "$RUN_INGRESS" \
  "${traffic[@]}" \
  --update-labels "commit=$APP_VERSION" \
  --allow-unauthenticated \
  --container api \
  --image "$API_IMAGE" --port 8080 \
  --cpu 1 --memory 2Gi \
  --update-secrets "$API_SECRETS" \
  --update-env-vars "^|^NODE_ENV=production|BETTER_AUTH_URL=$API_ORIGIN|CORS_ALLOWED_ORIGINS=$WEB_ORIGIN|WEB_APP_URL=$WEB_ORIGIN|TRUSTED_PROXIES=$TRUSTED_PROXIES|EMAIL_FROM=$EMAIL_FROM|REMINDER_SCHEDULER_SERVICE_ACCOUNT=$REMINDER_SCHEDULER_SA|RECEIPT_STORAGE_DRIVER=gcs|RECEIPT_STORAGE_BUCKET=$RECEIPT_STORAGE_BUCKET" \
  --container clamav \
  --image "$CLAMAV_IMAGE" \
  --cpu 1 --memory 3Gi \
  --update-env-vars "CLAMAV_NO_MILTERD=true" \
  --startup-probe "tcpSocket.port=3310,initialDelaySeconds=10,periodSeconds=10,timeoutSeconds=5,failureThreshold=24"
