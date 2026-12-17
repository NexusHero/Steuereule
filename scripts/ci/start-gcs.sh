#!/usr/bin/env bash
# A mirror can rate-limit this uncommon image before the contract tests even start.
# The overlay is generated from docker-compose.yml. Dropping it uses the same pinned
# repository and digest on Docker Hub. Never retry a failed health check as a pull.
set -euo pipefail

overlay="$RUNNER_TEMP/registry-images.json"
image=$(jq -er '.services["fake-gcs"].image' "$overlay")
if [[ ! "$image" =~ ^mirror\.gcr\.io/fsouza/fake-gcs-server:[^@]+@sha256:[a-f0-9]{64}$ ]]; then
  echo '::error::Expected a digest-pinned GCS emulator in the Compose overlay.'
  exit 1
fi

compose=(docker compose -f docker-compose.yml)
if docker pull --quiet "$image"; then
  compose+=(-f "$overlay")
else
  echo 'Mirror unavailable, pulling the same digest from Docker Hub.'
  scripts/ci/pull-image.sh "${image#mirror.gcr.io/}"
fi
"${compose[@]}" --profile contract up -d --pull never --wait fake-gcs
