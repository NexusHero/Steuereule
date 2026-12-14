import { readFileSync } from 'node:fs'

// Renewal intervals are review policy. A record is an attestation, never an audit of the referenced material.
export const controls = [
  ['recovery', 'Recovery', 'SRE', 90, 'Full recovery rehearsal'],
  ['staging', 'Operations', 'Platform', 90, 'Staging and cloud controls'],
  ['release', 'Operations', 'Release', 90, 'Signed release and rollback'],
  ['mfa', 'Operations', 'IAM', 90, 'Privileged MFA enforcement'],
  ['dpia', 'Operations', 'Privacy', 365, 'Approved privacy assessment'],
  ['incident', 'Operations', 'SRE', 90, 'Incident exercise'],
  ['external', 'Independent', 'Security', 365, 'External assessment and retest'],
  ['passkey', 'Operations', 'Web', 90, 'Web passkey acceptance'],
  ['dashboard', 'Operations', 'Security', 30, 'Review dashboard and assign actions'],
  ['access', 'Operations', 'IAM', 90, 'Access recertification'],
  ['restore', 'Recovery', 'SRE', 35, 'Cloud SQL rehearsal'],
  ['contact', 'Operations', 'Security', 90, 'Reporting channel receipt'],
  ['notice', 'Operations', 'Release', 90, 'User notification rehearsal'],
  ['retention', 'Recovery', 'Privacy', 90, 'Deletion and retention reconciliation'],
  ['keys', 'Recovery', 'Platform', 90, 'Key lifecycle rehearsal'],
  ['annual', 'Independent', 'Governance', 365, 'Independent annual review'],
  ['monitoring', 'Operations', 'SRE', 90, 'Alert delivery and escalation'],
  ['vendors', 'Operations', 'Privacy', 180, 'Supplier review'],
  ['sdlc', 'Operations', 'Engineering', 90, 'Release control sampling'],
  ['training', 'Operations', 'Engineering', 365, 'Staff training'],
  ['ai', 'Operations', 'AI', 90, 'AI and MCP data boundaries'],
  ['isms', 'Independent', 'Governance', 365, 'Certification readiness review'],
]

// Technical checks can support a review. None can attest to an operator's decision.
const reviews = {
  recovery: ['Restore comparison and elapsed-time checks', 'Verify the full application, keys and loss window on the restored service'],
  staging: ['Deployment workflow', 'Check the deployed environment and effective permissions'],
  release: ['Release workflow', 'Verify the signature and exercise rollback on the deployed artifact'],
  mfa: ['Account security acceptance tests', 'Check enforcement for privileged production identities'],
  dpia: [null, 'Obtain the approved assessment for the current data flows'],
  incident: [null, 'Review a timed incident exercise and the corrective actions'],
  external: [null, 'Obtain the independent report and confirmation of retest'],
  passkey: ['Passkey browser tests', 'Verify supported physical devices and recovery'],
  dashboard: ['Weekly status report', 'Assign owners and verify follow-up'],
  access: ['Row isolation tests', 'Recertify actual privileged grants and remove obsolete access'],
  restore: ['Backup drill workflow', 'Review the recovery point, restored data and cleanup'],
  contact: [null, 'Verify receipt by the designated security contact'],
  notice: [null, 'Rehearse delivery and verify recipients and timing'],
  retention: ['Export and deletion acceptance tests', 'Reconcile current retention rules with actual backups'],
  keys: ['Per-user encryption and deletion tests', 'Witness key rotation and restored access with approved keys'],
  annual: [null, 'Obtain an independent annual assessment'],
  monitoring: [null, 'Confirm alert delivery to the on-call role and escalation'],
  vendors: [null, 'Review supplier contracts and current processing locations'],
  sdlc: ['Quality and supply-chain workflows', 'Sample actual releases against required approvals'],
  training: [null, 'Verify training records for the current staff'],
  ai: ['Advisor and MCP acceptance tests', 'Review the configured providers and approved data boundaries'],
  isms: [null, 'Obtain an independent readiness assessment and track remaining actions'],
}

const recoveryChecks = ['freshProject', 'pointInTime', 'keys', 'fields', 'receipts', 'deletion', 'application', 'cleanup']
const commonFields = ['owner', 'reviewer', 'result', 'date', 'reference']
const recoveryFields = [...commonFields, 'rtoMinutes', 'elapsedMinutes', 'rpoMinutes', 'lossMinutes', 'checks']

function onlyFields(value, allowed) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key))
}

function recoveryPassed(record) {
  if (record.checks !== undefined && (!onlyFields(record.checks, recoveryChecks) ||
    Object.values(record.checks).some(value => typeof value !== 'boolean'))) throw new Error('Invalid recovery checklist')
  for (const key of ['rtoMinutes', 'elapsedMinutes', 'rpoMinutes', 'lossMinutes']) {
    if (!Number.isFinite(record[key]) || record[key] < 0) throw new Error('Invalid recovery metric: ' + key)
  }

  return record.elapsedMinutes > 0 && record.elapsedMinutes <= record.rtoMinutes &&
    record.lossMinutes <= record.rpoMinutes && recoveryChecks.every(key => record.checks?.[key] === true)
}

export function assess(records, today) {
  if (records === null || Array.isArray(records) || typeof records !== 'object') throw new Error('Expected evidence by control')
  for (const key of Object.keys(records)) {
    if (!controls.some(([id]) => id === key)) throw new Error('Unknown control identifier')
  }
  return controls.map(([id, area, role, days, name], index) => {
    const priority = index < 7 ? 'P0' : index < 15 ? 'P1' : 'P2'
    const [check, review] = reviews[id]
    const row = { id, area, role, days, name, priority, check, review, automation: check ? 'partial' : 'manual' }
    if (!Object.hasOwn(records, id)) return { ...row, status: 'missing', due: 'now' }
    const record = records[id]
    if (!onlyFields(record, id === 'recovery' ? recoveryFields : commonFields)) throw new Error('Invalid evidence fields for ' + id)
    const { owner, reviewer, result, date, reference } = record
    const timestamp = Date.parse(date)
    if (![owner, reviewer, reference].every(value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value)) ||
      owner.toLowerCase() === reviewer.toLowerCase() || !['pass', 'fail'].includes(result) ||
      !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date || date > today) {
      throw new Error('Invalid evidence: ' + id)
    }
    const due = new Date(timestamp + days * 86400000).toISOString().slice(0, 10)
    const passed = result === 'pass' && (id !== 'recovery' || recoveryPassed(record))
    const status = !passed ? 'failed' : today >= due ? 'expired' : 'current'
    const dueSoon = status === 'current' && Date.parse(due) - Date.parse(today) <= 7 * 86400000
    return { ...row, owner, reference, due: passed ? due : 'now', dueSoon, status }
  })
}

export function actions(rows) {
  return rows.filter(row => row.status !== 'current' || row.dueSoon)
    .map(({ id, priority, role, due, status }) => ({ id, priority, role, due, status }))
}

export function dashboard(rows) {
  const lines = ['## Security operations', '', 'Reviewed records only. Verify the underlying reports before sign-off.', '']
  const blockers = rows.filter(row => row.priority === 'P0' && row.status !== 'current')
  const renewals = rows.filter(row => row.dueSoon).sort((a, b) => a.due.localeCompare(b.due))
  lines.push('- P0 outstanding: ' + blockers.length + (blockers.length ? ' (' + blockers.map(row => row.id).join(', ') + ')' : ''))
  lines.push('- Due within 7 days: ' + (renewals.map(row => row.id).join(', ') || 'none'))
  for (const area of ['Operations', 'Recovery', 'Independent']) {
    const group = rows.filter(row => row.area === area)
    lines.push('- ' + area + ': ' + group.filter(row => row.status === 'current').length + '/' + group.length + ' current')
  }
  lines.push('', '|Priority|Control|Role|Review days|Due UTC|Status|', '|---|---|---|---|---|---|')
  for (const row of rows) {
    lines.push('| ' + [row.priority, row.id + ' — ' + row.name, row.role, row.days, row.due, row.status].join(' | ') + ' |')
  }
  lines.push('', '### Independent verification', '', '|Control|Supporting check|Review required|', '|---|---|---|')
  for (const row of rows) lines.push('| ' + [row.id, row.check ?? 'Manual', row.review].join(' | ') + ' |')
  return lines.join('\n')
}

if (import.meta.main) {
  const records = JSON.parse(readFileSync(new URL('./security-evidence.json', import.meta.url), 'utf8'))
  const rows = assess(records, new Date().toISOString().slice(0, 10))
  console.log(process.argv.includes('--actions') ? JSON.stringify(actions(rows), null, 2) : dashboard(rows))
  if (process.argv.includes('--require-current') && rows.some(row => row.status !== 'current')) process.exitCode = 1
}
