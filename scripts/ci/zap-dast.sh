#!/usr/bin/env bash
# OWASP ZAP Baseline & OpenAPI DAST pentest against the production containers (CI job `e2e: OWASP ZAP DAST`).
# ZAP writes its config and report into /zap/wrk as its own user, which is not the runner's:
# a fresh, world-writable folder outside the checkout instead of the repo itself. The JSON reports (-J) stay
# there; the job uploads them for the security report (security-report.yml).
# (zaproxy:stable of 2026-11-17 failed with „Permission denied: /zap/wrk/zap.yaml“).

set -e

# ZAP listens on a fixed port: left to itself the scan script picks a random free one and ZAP can lose the race for it
# ("Failed to start the main proxy: Address already in use"). 8090 is below the ephemeral range and used by no service here.
ZAP_PORT=8090
ZAP_WRK="$RUNNER_TEMP/zap-wrk"
mkdir -p "$ZAP_WRK"
cp apps/api/openapi.json "$ZAP_WRK/openapi.json"
chmod -R a+rwX "$ZAP_WRK"
# One name for both scans, pulled with retries: a registry that hiccups must not fail the scan (pull-image.sh).
ZAP_IMAGE='ghcr.io/zaproxy/zaproxy:stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c'
scripts/ci/pull-image.sh "$ZAP_IMAGE"
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  "$ZAP_IMAGE" \
  zap-baseline.py -t http://localhost:8080 -P "$ZAP_PORT" -I -m 1 -J zap-baseline.json
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  "$ZAP_IMAGE" \
  zap-api-scan.py -t /zap/wrk/openapi.json -f openapi -O http://localhost:3000 -P "$ZAP_PORT" -I -J zap-api.json
