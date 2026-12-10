#!/usr/bin/env bash
# Pulls a container image before a job uses it, and tries again when the registry does not answer.
# `docker run` pulls a missing image once: a registry that answers 503 for a moment (ghcr.io on 2026-12-10,
# PR #688) then fails a job whose code is fine. Five attempts over about two and a half minutes ride out
# such a moment; a registry that stays away still fails the job, with the registry's own message.
#
#   scripts/ci/pull-image.sh <image> [<image> ...]
#
# PULL_ATTEMPTS and PULL_WAIT_SECONDS (the first wait, doubled each time) exist for the test.
set -euo pipefail

attempts="${PULL_ATTEMPTS:-5}"
first_wait="${PULL_WAIT_SECONDS:-10}"

if [[ "$#" -eq 0 ]]; then
  echo "usage: $0 <image> [<image> ...]" >&2
  exit 2
fi

for image in "$@"; do
  wait="$first_wait"
  attempt=1
  until docker pull --quiet "$image"; do
    if [[ "$attempt" -ge "$attempts" ]]; then
      echo "::error::Could not pull $image after $attempts attempts: the registry does not deliver it."
      exit 1
    fi
    echo "Pulling $image failed (attempt $attempt of $attempts), next attempt in ${wait}s."
    sleep "$wait"
    wait=$((wait * 2))
    attempt=$((attempt + 1))
  done
done
