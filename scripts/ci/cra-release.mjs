import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { buildReport, readScans } from './security-report.mjs'
import { template, userNotice, verifyRelease } from './cra-gate.mjs'
import { decisions } from './cra-policy.mjs'

const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_REF_NAME: tag, GITHUB_RUN_ID: run } = process.env
const identity = { repo, sha, tag }
const root = process.argv[2]
const output = join(root, 'report')
const now = new Date()
const read = file => readFileSync(join(root, file))
const local = file => JSON.parse(readFileSync(new URL(file, import.meta.url)))
const json = value => JSON.stringify(value, null, 2) + '\n'
const digest = value => createHash('sha256').update(value).digest('hex')

if (root === '--notice') {
  process.stdout.write(userNotice(JSON.parse(readFileSync(process.argv[3]))))
  process.exit(0)
}

if (root === '--template') {
  process.stdout.write(json(template(identity, local('./security-evidence.json'))))
  process.exit(0)
}

function evaluate() {
  const operations = local('./security-evidence.json')
  const catalogue = local('./cra-catalogue.json')
  const blockers = []
  if (process.env.GITHUB_WORKFLOW_REF !== repo + '/.github/workflows/release.yml@refs/tags/' + tag) {
    blockers.push('release-workflow')
  }
  let inputs
  let report
  if (process.argv[3] === '--recheck') {
    const previous = JSON.parse(read('report/cra-release.json'))
    if (!run || previous.run !== run || previous.decision !== 'approved' ||
        previous.tag !== tag || previous.sha !== sha || previous.repo !== repo ||
        !Number.isFinite(Date.parse(previous.generatedAt)) ||
        now < new Date(previous.generatedAt) || now - Date.parse(previous.generatedAt) >= 86400000) blockers.push('receipt')
    inputs = previous.inputs
    report = previous.report
  } else {
    try {
      inputs = JSON.parse(read('inputs.json'))
    } catch {
      blockers.push('collection')
    }
    const scans = readScans(join(root, 'scans'))
    report = buildReport({
      catalogue, runs: inputs?.jobs ?? [], scans, repo, sha,
      exists: existsSync,
    })
  }
  if (!run || !inputs?.complete || inputs.sha !== sha || inputs.repo !== repo) blockers.push('collection')
  let bytes
  let notice
  let signatures
  try {
    notice = read('report/cra-user-information.md').toString('utf8')
    bytes = read('report/cra-approval.json')
    signatures = ['release', 'independent'].map(role => read('report/cra-' + role + '.sig'))
  } catch {
    blockers.push('missing-dossier')
  }
  const keys = [process.env.CRA_RELEASE_PUBLIC_KEY, process.env.CRA_INDEPENDENT_PUBLIC_KEY]
  const result = verifyRelease({ identity, operations, report, now, keys, bytes, signatures, notice })
  blockers.push(...result.blockers)
  // The PR preview is provisional. The top-level result is the decision for this release.
  delete report.release
  return { inputs, report, decisions, approvalDigest: bytes && digest(bytes), blockers: [...new Set(blockers)] }
}

let result
try {
  result = evaluate()
} catch {
  // Do not leak input data from parse errors into public job logs.
  result = { blockers: ['invalid-input'] }
}
const decision = result.blockers.length ? 'blocked' : 'approved'
const receipt = { ...identity, run, generatedAt: now.toISOString(), decision, ...result }
const summary = [
  '## CRA production release — ' + decision, '',
  'Commit `' + sha + '` · ' + receipt.generatedAt, '',
  'Blockers — ' + (result.blockers.join(', ') || 'none'), '',
  'Internal release decision. Legal responsibility remains with the manufacturer.', '',
].join('\n')
if (process.argv[3] !== '--recheck') {
  mkdirSync(output, { recursive: true })
  writeFileSync(join(output, 'cra-release.json'), json(receipt))
  writeFileSync(join(output, 'cra-release.md'), summary)
}
console.log(summary)
if (decision !== 'approved') process.exitCode = 1
