#!/usr/bin/env bash
# Starts the failed jobs of a workflow run again when one of them never got a runner.
# GitHub cancels a job it could not hand to a hosted runner („The job was not acquired by Runner of type
# hosted even after multiple attempts“, „… repeatedly failed to be acquired“). No step ran, so the red check
# says nothing about the commit (2026-12-10: the iOS build in 20 of 40 runs, the vordrucke job on main).
# A job that ran and failed carries no such annotation and is never started again by this script alone.
# A run whose commit is no longer the newest of its branch is not started again either (see below).
#
# Usage: REPO=owner/name scripts/ci/rerun-unacquired.sh <run id> <attempt of that run>
# MAX_ATTEMPTS (default 3) bounds it: a runner shortage that lasts leaves the check red.
set -euo pipefail

run_id="${1:?run id}"
attempt="${2:?attempt of the run}"
max_attempts="${MAX_ATTEMPTS:-3}"
api="$(dirname "$0")/gh-api-retry.sh"

if [[ "$attempt" -ge "$max_attempts" ]]; then
  echo "Run $run_id is at attempt $attempt of $max_attempts; not starting it again."
  exit 0
fi

unacquired=0
while read -r job_id; do
  [[ -n "$job_id" ]] || continue
  if "$api" "repos/$REPO/check-runs/$job_id/annotations" --jq '.[].message' |
    grep -qE 'was not acquired by Runner|failed to be acquired'; then
    echo "Job $job_id never got a runner."
    unacquired=$((unacquired + 1))
  fi
done < <("$api" "repos/$REPO/actions/runs/$run_id/attempts/$attempt/jobs" --paginate \
  --jq '.jobs[] | select(.conclusion == "cancelled" or .conclusion == "failure") | .id')

if [[ "$unacquired" -eq 0 ]]; then
  echo "Every job of run $run_id got a runner; nothing to start again."
  exit 0
fi
# Only the newest commit of a branch is started again. The CI workflows share one concurrency group per ref
# and cancel what is in progress: a run of an older commit that starts again takes that group and cancels the
# run of the commit that replaced it (2026-12-10, PR 692: the rerun of f8db695d cancelled every job of 735ed99f).
read -r head_repo head_branch head_sha < <("$api" "repos/$REPO/actions/runs/$run_id" \
  --jq '[.head_repository.full_name // "-", .head_branch // "-", .head_sha] | join(" ")')
if [[ "$head_repo" != "$REPO" ]]; then
  echo "Run $run_id is of $head_repo; whether its commit is still the newest cannot be read here. Not starting it again."
  exit 0
fi
# A branch that is gone has no newest commit: the read fails and the run is left as it is.
tip="$("$api" "repos/$REPO/branches/$head_branch" --jq '.commit.sha' 2>/dev/null || true)"
if [[ "$tip" != "$head_sha" ]]; then
  echo "Run $run_id is of $head_sha, but $head_branch is at ${tip:-no commit}; a newer run has its place. Not starting it again."
  exit 0
fi

gh run rerun "$run_id" --repo "$REPO" --failed
echo "Started the failed jobs of run $run_id again (attempt $((attempt + 1)) of $max_attempts)."
