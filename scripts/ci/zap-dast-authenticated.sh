#!/usr/bin/env bash
# OWASP ZAP OpenAPI scan signed in as a synthetic test account, against the production containers (CI job
# `e2e: OWASP ZAP DAST`, after the unauthenticated scans of zap-dast.sh). The unauthenticated scan reaches only the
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
curl --fail --silent --show-error -b "$JAR" -H 'Content-Type: application/json' -H "Origin: $WEB" \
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
docker run --rm --network host \
  -v "$ZAP_WRK:/zap/wrk:rw" \
  -e ZAP_AUTH_HEADER=Cookie \
  -e ZAP_AUTH_HEADER_VALUE="$cookie" \
  ghcr.io/zaproxy/zaproxy:stable \
  zap-api-scan.py -t /zap/wrk/openapi.json -f openapi -O "$API" -I \
  -r zap-authenticated-report.html -J zap-api-authenticated.json \
  -z "-config replacer.full_list(0).description=origin -config replacer.full_list(0).enabled=true -config replacer.full_list(0).matchtype=REQ_HEADER -config replacer.full_list(0).matchstr=Origin -config replacer.full_list(0).regex=false -config replacer.full_list(0).replacement=$WEB"

if ! signed_in; then
  echo "::error::The session cookie no longer works after the authenticated scan: some request of the scan ended the session, so the scan did not cover the signed-in surface throughout. Leave that operation out of the scanned description (see the header of this script)."
  exit 1
fi
# The security report (scripts/ci/security-report.mjs) reads every zap-*.json the job uploads from zap-wrk.
mkdir -p "$RUNNER_TEMP/zap-wrk"
cp "$ZAP_WRK/zap-api-authenticated.json" "$RUNNER_TEMP/zap-wrk/"
echo "Authenticated ZAP scan finished with the session intact; report: $ZAP_WRK/zap-authenticated-report.html"
