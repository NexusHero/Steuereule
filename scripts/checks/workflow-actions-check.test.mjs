// node --test scripts/checks/workflow-actions-check.test.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { findViolations, patternAdmits, refusal, usedActions } from './workflow-actions-check.mjs'

const SHA = '881c63bd87e38389154debd8331404ce7ca8a3ab'
const policy = { github_owned_allowed: true, verified_allowed: false, patterns_allowed: ['pnpm/action-setup@*', 'SonarSource/*'] }

function githubDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-actions-'))
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), source)
  }
  return dir
}

test('reads a uses of a step, of a step that starts with it, of a job, quoted, and skips a comment', () => {
  const source = `jobs:\n  a:\n    uses: ./.github/workflows/x.yml\n  b:\n    steps:\n      - uses: actions/checkout@${SHA} # v7\n      - name: n\n        uses: 'pnpm/action-setup@${SHA}'\n      # - uses: evil/action@v1\n`
  assert.deepEqual(usedActions(source), [
    { uses: './.github/workflows/x.yml', line: 3 },
    { uses: `actions/checkout@${SHA}`, line: 6 },
    { uses: `pnpm/action-setup@${SHA}`, line: 8 },
  ])
})

test('a pattern admits by owner or by action, and nothing that only starts like it', () => {
  assert.equal(patternAdmits('SonarSource/*', `SonarSource/sonarqube-scan-action@${SHA}`), true)
  assert.equal(patternAdmits('pnpm/action-setup@*', `pnpm/action-setup@${SHA}`), true)
  assert.equal(patternAdmits('pnpm/action-setup@*', `pnpm/action-setup-evil@${SHA}`), false)
  assert.equal(patternAdmits('pnpm/action-setup@*', `evil/pnpm/action-setup@${SHA}`), false)
  assert.equal(patternAdmits('a.b/c@*', `axb/c@${SHA}`), false)
})

test('the case of 2026-12-01: an action the list does not know is refused', () => {
  assert.match(refusal(`sigstore/cosign-installer@${SHA}`, policy), /not on the list/)
  assert.equal(refusal(`sigstore/cosign-installer@${SHA}`, { ...policy, patterns_allowed: ['sigstore/cosign-installer@*'] }), null)
})

test("GitHub's own actions pass only while the policy says so; local ones always do", () => {
  assert.equal(refusal(`actions/checkout@${SHA}`, policy), null)
  assert.equal(refusal(`github/codeql-action/init@${SHA}`, policy), null)
  assert.match(refusal(`actions/checkout@${SHA}`, { ...policy, github_owned_allowed: false }), /not on the list/)
  assert.equal(refusal('./.github/actions/setup-workspace', policy), null)
})

test('a tag, a branch or a short SHA is refused even for an allowed action', () => {
  for (const ref of ['v4', 'main', SHA.slice(0, 12)]) assert.match(refusal(`pnpm/action-setup@${ref}`, policy), /full commit SHA/)
  assert.match(refusal('pnpm/action-setup', policy), /full commit SHA/)
})

test('findings name the file and the line, in workflows and in composite actions', () => {
  const dir = githubDir({
    'workflows/deploy.yml': `jobs:\n  a:\n    steps:\n      - uses: sigstore/cosign-installer@${SHA}\n`,
    'workflows/ok.yml': `jobs:\n  a:\n    steps:\n      - uses: pnpm/action-setup@${SHA}\n`,
    'actions/setup/action.yml': `runs:\n  steps:\n    - uses: other/thing@v1\n`,
  })
  assert.deepEqual(findViolations(dir, policy), [
    `actions/setup/action.yml:3: other/thing@v1 is not pinned to a full commit SHA`,
    `workflows/deploy.yml:4: sigstore/cosign-installer@${SHA} is not on the list of allowed actions (.github/allowed-actions.json and Settings, Actions, General)`,
  ])
})
