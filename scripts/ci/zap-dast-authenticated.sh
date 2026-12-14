#!/usr/bin/env bash
# OWASP ZAP OpenAPI scan signed in as a synthetic test account, against the production containers (CI job
# `e2e: OWASP ZAP DAST signed in`, beside the unauthenticated scans of zap-dast.sh). The unauthenticated scan reaches only the
# 401 of every protected route; this one sends a real session cookie, so the active scan exercises the handlers
# behind the guards: validation, error paths, object access by id.
#
# The account is created the way the other gates of the production stack create theirs
# (e2e/prod-deploy/pdf-export-smoke.sh): sign-up over the API, the address verified in SQL as the link in the
# mail would (sign-up returns no session, ADR-0109), sign-in, one profile write. It is synthetic and lives only in
# this runner's throwaway database. Run from the repository root after .github/actions/boot-prod-stack.
#
# Left out of the scanned API description: DELETE /v1/account, which would delete the account mid-scan and leave
# the rest unauthenticated. The session is checked before and after the scan; a scan that lost it fails, because its
# result would no longer say anything about the signed-in surface.

set -euo pipefail

API=http://localhost:3000
WEB=http://localhost:8080
EMAIL=zap-dast-authenticated@example.com
PASSWORD=zap-dast-synthetic-password-1
# ZAP listens on a fixed port: left to itself the scan script picks a random free one and ZAP can lose the race for it
# ("Failed to start the main proxy: Address already in use"). 8090 is below the ephemeral range and used by no service here.
ZAP_PORT=8090
ZAP_WRK="$RUNNER_TEMP/zap-wrk-auth"
JAR="$(mktemp)"
env_value() { sed -n "s/^$1=//p" .env; }

curl --fail --silent --show-error -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -X POST "$API/api/auth/sign-up/email" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"name\":\"ZAP DAST\"}" >/dev/null
PGPASSWORD="$(env_value POSTGRES_PASSWORD)" psql -h localhost -U "$(env_value POSTGRES_USER)" -d "$(env_value POSTGRES_DB)" \
  -v ON_ERROR_STOP=1 -c "$(PRISMA_FIELD_ENCRYPTION_HASH_SALT="$(env_value PRISMA_FIELD_ENCRYPTION_HASH_SALT)" node e2e/harness/email-hash.mjs "$EMAIL")"
curl --fail --silent --show-error -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -X POST "$API/api/auth/sign-in/email" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" >/dev/null
# Every account has a second factor (ADR-0117) and the profile route refuses a session without it: set it up the way a
# person does. Confirming replaces the session, so the jar is written again.
ENABLED=$(curl --fail --silent --show-error -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -X POST "$API/api/auth/two-factor/enable" -d "{\"password\":\"$PASSWORD\"}")
TOTP_SECRET=$(node -e 'process.stdout.write(new URL(JSON.parse(process.argv[1]).totpURI).searchParams.get("secret"))' "$ENABLED")
curl --fail --silent --show-error -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -X POST "$API/api/auth/two-factor/verify-totp" \
  -d "{\"code\":\"$(node e2e/harness/second-factor.mjs "$TOTP_SECRET")\"}" >/dev/null
REVISION=$(curl --fail --silent --show-error -b "$JAR" -D - -o /dev/null "$API/v1/profile" \
  | awk 'tolower($1) == "x-case-revision:" {sub(/\r$/, "", $2); print $2}')
[[ -n "$REVISION" ]] || exit 1
curl --fail --silent --show-error -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -H "X-Case-Revision: $REVISION" \
  -X PUT "$API/v1/profile" \
  -d '{"firstName":"Zap","lastName":"Dast","steuerId":"02476291358","steuernummer":"18181508155"}' >/dev/null

# The Cookie header the browser would send: every cookie the jar holds for localhost (Netscape format, tab-separated).
cookie="$(awk -F '\t' '!/^#/ || /^#HttpOnly_/ { if (NF >= 7) printf "%s%s=%s", (n++ ? "; " : ""), $6, $7 }' "$JAR")"
if [[ -z "$cookie" ]]; then
  echo "::error::Sign-in set no cookie; the authenticated scan would run unauthenticated."
  exit 1
fi

signed_in() {
  [[ "$(curl --silent -o /dev/null -w '%{http_code}' -H "Cookie: $cookie" "$API/v1/profile")" == 200 ]]
}
if ! signed_in; then
  echo "::error::GET /v1/profile with the session cookie is not 200 before the scan."
  exit 1
fi

# Two routes an earlier run of this scan answered with 500 (the printout check and its checkout). Called with the same
# session before the scan (an account with only a profile) and after it (with whatever the scan wrote through the PUT
# and POST routes), so a 5xx comes with the API's own log, not only with ZAP's count.
probe_printout() {
  for probe in "GET /v1/steuerjahre/2025/ausdruck/pruefung" "POST /v1/steuerjahre/2025/ausdruck/checkout"; do
    status="$(curl --silent -o "$RUNNER_TEMP/zap-probe.txt" -w '%{http_code}' -X "${probe%% *}" -H "Cookie: $cookie" -H "Origin: $WEB" "$API${probe#* }")"
    echo "probe ($1): $probe -> $status"
    if [[ "$status" == 5* ]]; then
      echo "::warning::$probe answered $status ($1); the API's log follows."
      head -c 400 "$RUNNER_TEMP/zap-probe.txt"; echo
      docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --no-color --tail 120 api || true
    fi
  done
}
probe_printout "before the scan"

mkdir -p "$ZAP_WRK"
node -e '
  const fs = require("node:fs")
  const spec = JSON.parse(fs.readFileSync("apps/api/openapi.json", "utf8"))
  delete spec.paths["/v1/account"]?.delete
  fs.writeFileSync(process.argv[1], JSON.stringify(spec))
' "$ZAP_WRK/openapi.json"
chmod -R a+rwX "$ZAP_WRK"

# ZAP_AUTH_HEADER and ZAP_AUTH_HEADER_VALUE: ZAP itself sets this header on every request it sends
# (HttpSenderAuthHeaderListener; every request goes to localhost here). The Origin header, a replacer rule, lets
# state-changing requests past the origin check, as the web app's own requests are.
# Pulled with retries: a registry that hiccups must not fail the scan (pull-image.sh).
ZAP_IMAGE='ghcr.io/zaproxy/zaproxy:stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c'
scripts/ci/pull-image.sh "$ZAP_IMAGE"
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  -e ZAP_AUTH_HEADER=Cookie \
  -e ZAP_AUTH_HEADER_VALUE="$cookie" \
  "$ZAP_IMAGE" \
  zap-api-scan.py -t /zap/wrk/openapi.json -f openapi -O "$API" -P "$ZAP_PORT" -I \
  -r zap-authenticated-report.html -J zap-api-authenticated.json \
  -z "-config replacer.full_list(0).description=origin -config replacer.full_list(0).enabled=true -config replacer.full_list(0).matchtype=REQ_HEADER -config replacer.full_list(0).matchstr=Origin -config replacer.full_list(0).regex=false -config replacer.full_list(0).replacement=$WEB" \
  | tee "$ZAP_WRK/zap-console.txt"

if ! signed_in; then
  echo "::error::The session cookie no longer works after the authenticated scan: some request of the scan ended the session, so the scan did not cover the signed-in surface throughout. Leave that operation out of the scanned description (see the header of this script)."
  exit 1
fi
probe_printout "after the scan"
# zap-api-scan.py runs with -I (its exit code ignores warnings). The verdict comes from ZAP's report instead: a High
# alert, a 5xx that is not one of the documented "not configured" answers, or signs of a lost session fail the job
# (scripts/ci/zap-report-check.mjs). The job uploads the report as security-scan-results-zap-authenticated.
node --test scripts/ci/zap-report-check.test.mjs
# ZAP's console summary carries the status codes the JSON report lacks: a High alert that only the rate limiter
# answered (429) is logged as an untested route instead of failing the job.
jq -n --slurpfile report "$ZAP_WRK/zap-api-authenticated.json" --rawfile console "$ZAP_WRK/zap-console.txt" \
  '{report: $report[0], console: $console}' | node scripts/ci/zap-report-check.mjs
echo "Authenticated ZAP scan finished with the session intact; report: $ZAP_WRK/zap-authenticated-report.html"
