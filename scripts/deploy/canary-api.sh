#!/usr/bin/env bash
# Canary rollout of the API in production (staging deploys straight to all traffic). deploy-api.sh has created the
# new revision without traffic, tagged canary-<commit>. This script
#   1. smoke-tests the new revision on its own tag URL (/v1/health/ready, /v1/auth/capabilities),
#   2. gives it CANARY_PERCENT of the traffic,
#   3. reads its request counts from Cloud Monitoring once a minute for CANARY_MINUTES and decides with
#      scripts/release/canary-decision.mjs (5xx ratio above 1 % rolls back; a quiet canary needs zero 5xx),
#   4. promotes it to all traffic, or routes all traffic back to the previous revision and fails the deploy.
# The very first deploy of a service has no previous revision and nothing to compare: it is not run then.

set -euo pipefail

CANARY_PERCENT=10
CANARY_MINUTES=10
service=steuereule-api
tag="canary-$APP_VERSION"

if [[ "$TARGET_ENV" != production ]]; then
  echo "::error::The canary runs in production only (this is '$TARGET_ENV')."
  exit 1
fi
if [[ -z "${PREV_API_REVISION:-}" ]]; then
  echo "::notice::First deploy of $service: no previous revision, no canary."
  exit 0
fi

# Not `read` from a process substitution: under set -e a failed read would end the script before the error below.
tagged="$(gcloud run services describe "$service" --region "$REGION" --format=json |
  jq -r --arg tag "$tag" '.status.traffic[] | select(.tag == $tag) | "\(.revisionName) \(.url)"')"
revision="${tagged%% *}"
url="${tagged#* }"
if [[ -z "$tagged" || -z "$revision" || -z "$url" || "$url" == "$tagged" ]]; then
  echo "::error::No revision tagged $tag on $service: deploy-api.sh must deploy it with --no-traffic --tag $tag."
  exit 1
fi

# Each deploy adds a tag; without removing it the service collects one tag (and one tag URL) per release.
untag() {
  gcloud run services update-traffic "$service" --region "$REGION" --remove-tags "$tag" --quiet || true
}

rollback() {
  echo "::error::Canary $revision rolled back: $1"
  gcloud run services update-traffic "$service" --region "$REGION" --to-revisions "$PREV_API_REVISION=100" --quiet
  untag
  exit 1
}

# The tag URL is a run.app address: reachable only with direct ingress. Behind the load balancer
# (GCP_RUN_INGRESS=internal-and-cloud-load-balancing) it is closed to this runner, and the canary is judged by its
# request counts alone; the full smoke test runs through the public origins after the rollout.
if [[ "$RUN_INGRESS" == all ]]; then
  curl -fsS --retry 5 --retry-delay 5 --retry-all-errors "$url/v1/health/ready" >/dev/null || rollback "its tag URL does not answer /v1/health/ready"
  curl -fsS --retry 5 --retry-delay 5 --retry-all-errors "$url/v1/auth/capabilities" >/dev/null || rollback "its tag URL does not answer /v1/auth/capabilities"
else
  echo "::notice::Ingress is restricted to the load balancer: the tag URL of $revision is closed, so its smoke test is skipped and the request counts decide."
fi

gcloud run services update-traffic "$service" --region "$REGION" --to-tags "$tag=$CANARY_PERCENT" --quiet
echo "::notice::$revision serves $CANARY_PERCENT % of the traffic for $CANARY_MINUTES minutes"
started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
counts="$(mktemp)"

read_counts() {
  local now window
  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  window=$(( $(date -u +%s) - $(date -u -d "$started" +%s) + 60 ))
  curl -fsS -G "https://monitoring.googleapis.com/v3/projects/$PROJECT_ID/timeSeries" \
    -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    --data-urlencode "filter=metric.type=\"run.googleapis.com/request_count\" AND resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$service\" AND resource.labels.revision_name=\"$revision\"" \
    --data-urlencode "interval.startTime=$started" \
    --data-urlencode "interval.endTime=$now" \
    --data-urlencode "aggregation.alignmentPeriod=${window}s" \
    --data-urlencode "aggregation.perSeriesAligner=ALIGN_SUM" \
    --data-urlencode "aggregation.crossSeriesReducer=REDUCE_SUM" \
    --data-urlencode "aggregation.groupByFields=metric.labels.response_code_class" > "$counts"
}

for minute in $(seq 1 "$CANARY_MINUTES"); do
  sleep 60
  read_counts || rollback "Cloud Monitoring could not be read"
  # Only a clear failure ends the watch early; promotion waits for the whole window.
  if ! decision="$(node scripts/release/canary-decision.mjs < "$counts")"; then
    rollback "${decision#canary: rollback — } (minute $minute)"
  fi
  echo "minute $minute: $decision"
done

gcloud run services update-traffic "$service" --region "$REGION" --to-revisions "$revision=100" --quiet
untag
echo "::notice::Canary $revision promoted to all traffic: ${decision#canary: promote — }"
