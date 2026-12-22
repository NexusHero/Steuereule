#!/usr/bin/env bash
# Read trusted main push runs, never PR check names or a report supplied by a release author.
set -euo pipefail
if [[ "$#" -ne 0 ]]; then
  echo "This command takes no arguments." >&2
  exit 2
fi
root="${RUNNER_TEMP:?}/cra"
repo="${GITHUB_REPOSITORY:?}"
sha="${GITHUB_SHA:?}"
api="repos/$repo/actions"
mkdir -p "$root/scans"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
scripts/ci/gh-api-retry.sh "$api/runs?head_sha=$sha&event=push&branch=main&per_page=100" --paginate \
  --jq '.workflow_runs[] | {id,path,head_branch,head_sha,event,status,conclusion,run_attempt,repo:.head_repository.full_name}' > "$work/runs"
for workflow in ci quality security codeql load; do
  # GitHub returns both file.yml and file.yml@main. Group before checking the ref and
  # result so a failed newer run can never expose an older successful one.
  jq -se --arg path ".github/workflows/$workflow.yml" --arg sha "$sha" --arg repo "$repo" '
    map(select((.path | split("@")[0]) == $path)) | max_by(.id) |
    select(.path == $path or .path == ($path + "@main") or .path == ($path + "@refs/heads/main") or .path == ($path + "@" + $sha)) |
    select(.repo == $repo and .event == "push" and .head_branch == "main" and .head_sha == $sha and
      .status == "completed" and .conclusion == "success" and (.id | type == "number"))' \
    "$work/runs" > "$work/$workflow.run"
  id="$(jq -r '.id' "$work/$workflow.run")"
  scripts/ci/gh-api-retry.sh "$api/runs/$id/jobs?filter=all&per_page=100" --paginate \
    --jq '.jobs[] | {id,run_id,head_sha,name,status,conclusion,completed_at}' > "$work/$workflow.jobs"
  jq -se --arg sha "$sha" --argjson id "$id" 'length > 0 and all(.head_sha == $sha and .run_id == $id)' "$work/$workflow.jobs" >/dev/null
  case "$workflow" in
    ci) artifacts=(cyclonedx-sbom security-scan-results-images security-scan-results-zap security-scan-results-zap-authenticated) ;;
    security) artifacts=(security-scan-results-audit) ;;
    *) continue ;;
  esac
  for name in "${artifacts[@]}"; do
    gh run download "$id" --repo "$repo" --name "$name" --dir "$root/scans/$name"
  done
done
# Only aggregate alert counts go into the receipt. Never upload the raw scan folder.
scripts/ci/gh-api-retry.sh "repos/$repo/dependabot/alerts?per_page=100&state=open,fixed,dismissed,auto_dismissed" --paginate |
  jq -se 'select(length > 0 and all(type == "array")) | add' > "$root/scans/dependabot-alerts.json"
jq -n --arg repo "$repo" --arg sha "$sha" --slurpfile jobs <(cat "$work"/*.jobs) --slurpfile runs <(cat "$work"/*.run) \
  '{repo:$repo,sha:$sha,jobs:$jobs,runs:$runs,complete:true}' > "$work/inputs.json"
mv "$work/inputs.json" "$root/inputs.json"
