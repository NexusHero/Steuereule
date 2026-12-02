// Every action a workflow or a composite action uses must be one the repository's Actions policy admits, and must be
// pinned to a full commit SHA. The policy (Settings, Actions, General) allows GitHub's own actions and a list of
// third-party patterns; a workflow that uses anything else is refused before any job starts ("startup_failure"),
// and for a workflow_run or release trigger that shows only after the merge. On 2026-12-01 deploy.yml gained
// sigstore/cosign-installer without the policy knowing it, and every deploy from main failed at startup.
// .github/allowed-actions.json is the list in the shape the GitHub API takes it, so an admin applies a change with
//   gh api -X PUT repos/{owner}/{repo}/actions/permissions/selected-actions --input .github/allowed-actions.json
// The check cannot read the live setting (the workflow token has no admin scope): it holds the workflows to the file.
// The list may name an action no workflow names: one that an allowed action runs inside itself is subject to the
// policy as well (aquasecurity/trivy-action runs aquasecurity/setup-trivy), and this check does not read those.
// Plain Node, no YAML dependency: a `uses:` key is a line of its own in every workflow here.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The owners GitHub's "actions created by GitHub" setting covers. */
const GITHUB_OWNERS = new Set(['actions', 'github'])

/** Every `uses:` value in one workflow or action source, with its line number. */
export function usedActions(source) {
  const found = []
  source.split('\n').forEach((line, index) => {
    const match = /^\s*(?:-\s+)?uses:\s*['"]?([^\s'"#]+)/.exec(line)
    if (match) found.push({ uses: match[1], line: index + 1 })
  })
  return found
}

/** Whether a policy pattern admits a `uses:` value; `*` stands for any run of characters, as in the setting. */
export function patternAdmits(pattern, uses) {
  const escaped = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${escaped.join('.*')}$`).test(uses)
}

/** Why one `uses:` value would be refused, or null when the policy admits it. */
export function refusal(uses, policy) {
  // An action or workflow of this repository is not subject to the policy.
  if (uses.startsWith('./')) return null
  if (uses.startsWith('docker://')) return 'a docker:// action is not on the list; add a pattern for it or use an action'
  const at = uses.lastIndexOf('@')
  const ref = at === -1 ? '' : uses.slice(at + 1)
  if (!/^[0-9a-f]{40}$/.test(ref)) return 'is not pinned to a full commit SHA'
  const owner = uses.slice(0, uses.indexOf('/'))
  if (policy.github_owned_allowed && GITHUB_OWNERS.has(owner)) return null
  if (policy.patterns_allowed.some((pattern) => patternAdmits(pattern, uses))) return null
  return 'is not on the list of allowed actions (.github/allowed-actions.json and Settings, Actions, General)'
}

/** Workflow files and the action.yml of every composite action under .github. */
function sources(githubDir) {
  const workflows = readdirSync(join(githubDir, 'workflows'))
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => join(githubDir, 'workflows', file))
  const actionsDir = join(githubDir, 'actions')
  const actions = statSync(actionsDir, { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(actionsDir, { recursive: true })
        .filter((file) => /(^|[\\/])action\.ya?ml$/.test(file))
        .map((file) => join(actionsDir, file))
    : []
  return [...workflows, ...actions].sort((a, b) => a.localeCompare(b))
}

export function findViolations(githubDir, policy) {
  const violations = []
  for (const file of sources(githubDir)) {
    for (const { uses, line } of usedActions(readFileSync(file, 'utf8'))) {
      const reason = refusal(uses, policy)
      if (reason) violations.push(`${relative(githubDir, file)}:${line}: ${uses} ${reason}`)
    }
  }
  return violations
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const githubDir = fileURLToPath(new URL('../../.github/', import.meta.url))
  const policy = JSON.parse(readFileSync(join(githubDir, 'allowed-actions.json'), 'utf8'))
  const findings = findViolations(githubDir, policy)
  if (findings.length > 0) {
    console.error(`workflow-actions-check: ${findings.length} finding(s):`)
    for (const finding of findings) console.error(`  - ${finding}`)
    process.exit(1)
  }
  console.log('workflow-actions-check: every action used is on the list of allowed actions and pinned to a commit SHA')
}
