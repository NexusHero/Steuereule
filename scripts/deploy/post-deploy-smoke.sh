#!/usr/bin/env bash
# Post-deploy smoke test: health, auth capabilities, CORS and web against the deployed services.

set -e

# With direct ingress the run.app addresses answer, also before the domain is set up (first deploy). Once ingress is
# restricted to the load balancer (GCP_RUN_INGRESS=internal-and-cloud-load-balancing), run.app is closed to this
# runner and the test goes through the public origins, the way users reach the services.
if [[ "$RUN_INGRESS" == all ]]; then
  api_url="$(gcloud run services describe steuereule-api --region "$REGION" --format='value(status.url)')"
  web_url="$(gcloud run services describe steuereule-web --region "$REGION" --format='value(status.url)')"
  site_url="$(gcloud run services describe steuereule-website --region "$REGION" --format='value(status.url)')"
else
  api_url="$API_ORIGIN"
  web_url="$WEB_ORIGIN"
  site_url="https://$APP_DOMAIN"
fi
curl -fsS --retry 5 --retry-delay 5 --retry-all-errors "$api_url/v1/health/ready"
curl -fsS --retry 5 --retry-delay 5 --retry-all-errors "$api_url/v1/auth/capabilities"
cors_headers="$(curl -fsS --retry 5 --retry-delay 5 --retry-all-errors -D - -o /dev/null -H "Origin: $WEB_ORIGIN" "$api_url/v1/auth/capabilities" | tr -d '\r')"
echo "$cors_headers" | grep -qi "^access-control-allow-origin: $WEB_ORIGIN$" || {
  echo "::error::Post-deploy CORS verification failed for Origin $WEB_ORIGIN"
  exit 1
}
web_headers="$(curl -fsS --retry 5 --retry-delay 5 --retry-all-errors -D - -o /dev/null "$web_url/" | tr -d '\r')"
echo "$web_headers" | grep -qi "^content-security-policy: .*frame-src 'self' blob:" || {
  echo "::error::The web app answers without its Content-Security-Policy"
  exit 1
}
site_headers="$(curl -fsS --retry 5 --retry-delay 5 --retry-all-errors -D - -o /dev/null "$site_url/" | tr -d '\r')"
echo "$site_headers" | grep -qi "^content-security-policy: " || {
  echo "::error::The marketing site answers without its Content-Security-Policy"
  exit 1
}
expected_contact="$(cat e2e/cross-origin/security.txt)"
for host in "$web_url" "$site_url"; do
  contact="$(curl -fsS --retry 5 --retry-delay 5 --retry-all-errors "$host/.well-known/security.txt")"
  [[ "$contact" == "$expected_contact" ]] || {
    echo "::error::Deployed security.txt differs from the release on $host"
    exit 1
  }
done
echo "::notice::Deployed $API_IMAGE ($APP_VERSION) → $API_ORIGIN, $WEB_IMAGE → $WEB_ORIGIN"
