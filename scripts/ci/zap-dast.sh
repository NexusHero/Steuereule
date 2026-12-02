#!/usr/bin/env bash
# OWASP ZAP Baseline & OpenAPI DAST pentest against the production containers (CI job `e2e: OWASP ZAP DAST`).
# ZAP writes its config and report into /zap/wrk as its own user, which is not the runner's:
# a fresh, world-writable folder outside the checkout instead of the repo itself. The JSON reports (-J) stay
# there; the job uploads them for the security report (security-report.yml).
# (zaproxy:stable of 2026-11-17 failed with „Permission denied: /zap/wrk/zap.yaml“).

set -e

# -P below: ZAP's proxy listens on a fixed port. Without it the scan scripts draw a random one from 32768-61000, which
# is also the range of the runner's outgoing source ports, and ZAP can fail with "BindException: Address already in
# use" while it starts (see zap-dast-authenticated.sh). 8090 is outside that range and not published by the stack.

ZAP_WRK="$RUNNER_TEMP/zap-wrk"
mkdir -p "$ZAP_WRK"
cp apps/api/openapi.json "$ZAP_WRK/openapi.json"
chmod -R a+rwX "$ZAP_WRK"
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  ghcr.io/zaproxy/zaproxy:stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c \
  zap-baseline.py -t http://localhost:8080 -I -m 1 -P 8090 -J zap-baseline.json
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  ghcr.io/zaproxy/zaproxy:stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c \
  zap-api-scan.py -t /zap/wrk/openapi.json -f openapi -O http://localhost:3000 -I -P 8090 -J zap-api.json
