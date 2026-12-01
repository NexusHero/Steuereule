#!/usr/bin/env bash
# The images stage holds no deploy lock, so a slow build of an older commit can reach the rollout after a newer one has
# been deployed. Before anything changes, the rollout reads the commit the API service runs (its label commit, set by
# deploy-api.sh) and refuses a commit that is not newer: one that is an ancestor of the deployed commit, or not related
# to it. ALLOW_OLDER=true (the input allow_older of a deploy or release started by hand) lets a deliberate rollback
# through. A service without the label (before this check existed, or the first deploy) is not refused.

set -e

deployed="$(gcloud run services describe steuereule-api --region "$REGION" --format='value(metadata.labels.commit)' 2>/dev/null || true)"
if [[ -z "$deployed" ]]; then
  echo "::notice::steuereule-api carries no commit label yet; nothing to compare with."
  exit 0
fi
if [[ "$deployed" == "$APP_VERSION" ]]; then
  echo "::notice::Deploying $APP_VERSION again (the commit the service runs)."
  exit 0
fi
if git merge-base --is-ancestor "$deployed" HEAD 2>/dev/null; then
  echo "::notice::$APP_VERSION is newer than the deployed $deployed."
  exit 0
fi
if [[ "$ALLOW_OLDER" == true ]]; then
  echo "::warning::$APP_VERSION is not newer than the deployed $deployed; deploying it anyway (allow_older)."
  exit 0
fi
echo "::error::$APP_VERSION is not newer than the commit the service runs ($deployed): a slower build of an older commit would overwrite a newer deploy. Refused. For a deliberate rollback, run the deploy (or the Release workflow from its tag) by hand with allow_older."
exit 1
