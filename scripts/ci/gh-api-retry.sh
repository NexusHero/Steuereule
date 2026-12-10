#!/usr/bin/env bash
# `gh api "$@"`, tried again when GitHub's API does not answer with what was asked for.
# The API sometimes returns an error page instead of JSON (2026-12-10: „invalid character 'o' in literal
# null“ in the security report); one such answer must not fail a report whose inputs are fine. The output
# of a failed attempt is thrown away, so a caller never reads half an answer; after the last attempt the
# error of `gh` stands and the step fails.
#
# GH_API_ATTEMPTS and GH_API_WAIT_SECONDS (the first wait, doubled each time) exist for the test.
set -euo pipefail

attempts="${GH_API_ATTEMPTS:-4}"
wait="${GH_API_WAIT_SECONDS:-5}"
out="$(mktemp)"
trap 'rm -f "$out"' EXIT

attempt=1
until gh api "$@" > "$out"; do
  if [[ "$attempt" -ge "$attempts" ]]; then
    echo "::error::gh api did not answer after $attempts attempts." >&2
    exit 1
  fi
  echo "gh api failed (attempt $attempt of $attempts), next attempt in ${wait}s." >&2
  sleep "$wait"
  wait=$((wait * 2))
  attempt=$((attempt + 1))
done
cat "$out"
