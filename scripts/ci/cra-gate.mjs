import { createHash, createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { incidentReview } from './cra-incident.mjs'
import { assess } from './security-operations.mjs'
import { decisions, preview } from './cra-policy.mjs'
import { isReleaseRef } from '../release/guard.mjs'

const catalogue = JSON.parse(readFileSync(new URL('./cra-catalogue.json', import.meta.url)))
const topics = [...Object.keys(decisions), ...catalogue.requirements.map(row => row.id)]
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

export function template({ repo, sha, tag }, operations) {
  return {
    schema: 1, repo, sha, tag, retests: {}, operationsDigest: hash(JSON.stringify(operations)),
    drills: {
      incident: { aware: '', early: '', notification: '', final: '' },
      vulnerability: { aware: '', early: '', notification: '', mitigation: '', final: '' },
    },
    scope: '', scopeReason: '', classification: '', procedure: '', declaration: '',
    manufacturer: '', address: '', contact: '', website: '', coordinator: '',
    issued: '', expires: '', supportUntil: '', retainUntil: '',
    records: Object.fromEntries(topics.map(id => [id, {
      owner: '', reviewer: '', reference: '', digest: '', date: '', expires: '', approved: false,
    }])),
  }
}

function authentic(bytes, signatures, keys) {
  if (!bytes?.length || keys.length !== 2 || signatures.length !== 2) return false
  const trusted = keys.map(key => createPublicKey(key))
  return !trusted[0].equals(trusted[1]) && trusted.every((key, index) =>
    key.asymmetricKeyType === 'ed25519' && verify(null, bytes, key, signatures[index]))
}

function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

function anniversary(now, years) {
  const end = new Date(now)
  end.setUTCFullYear(end.getUTCFullYear() + years)
  return end.toISOString().slice(0, 10)
}

function approvedRecord(row, issued, today) {
  const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value)
  return row?.approved === true && [row.owner, row.reviewer, row.reference].every(identifier) &&
    row.owner.toLowerCase() !== row.reviewer.toLowerCase() &&
    typeof row.digest === 'string' && /^[a-f0-9]{64}$/.test(row.digest) &&
    validDay(row.date) && validDay(row.expires) && row.date <= issued && row.expires > today
}

function reviewErrors(data, now) {
  const today = now.toISOString().slice(0, 10)
  const errors = []
  if (!validDay(data.issued) || !validDay(data.expires) || data.issued > today || data.expires <= today ||
      Date.parse(data.expires) - Date.parse(data.issued) > 7 * 86400000) errors.push('approval-window')
  if (!validDay(data.supportUntil) || data.supportUntil < anniversary(now, 5)) errors.push('support-period')
  if (!validDay(data.retainUntil) || data.retainUntil < anniversary(now, 10) ||
      data.retainUntil < data.supportUntil) errors.push('retention-period')
  for (const kind of ['incident', 'vulnerability']) {
    const drill = data.drills?.[kind]
    if (!incidentReview(kind, drill, now).passed || drill.final.slice(0, 10) > data.issued ||
        now.getTime() - Date.parse(drill.final) >= 90 * 86400000) errors.push(kind + '-deadlines')
  }
  if (data.scope === 'inside') {
    if (!['standard', 'important-I', 'important-II', 'critical'].includes(data.classification) ||
        typeof data.procedure !== 'string' || data.procedure.trim().length < 3 ||
        typeof data.declaration !== 'string' || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s<>]+$/i.test(data.declaration)) errors.push('conformity-route')
  } else if (data.scope !== 'outside' || typeof data.scopeReason !== 'string' || data.scopeReason.trim().length < 20) {
    errors.push('scope-decision')
  }
  if (Object.keys(data.records ?? {}).length !== topics.length) errors.push('record-count')
  for (const id of topics) {
    const row = data.records?.[id]
    if (!approvedRecord(row, data.issued, today)) errors.push(id)
  }
  return errors
}

function validContact(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\s<>]/.test(value)) return false
  const parts = value.split('@')
  if (parts.length !== 2 || !parts[0] || parts[0].length > 64) return false
  const labels = parts[1].split('.')
  return labels.length >= 2 && labels.every(label => /^[a-z0-9-]{1,63}$/i.test(label) &&
    !label.startsWith('-') && !label.endsWith('-'))
}

export function verifyRelease({ identity, operations, report, now, keys, bytes, signatures, notice }) {
  const blockers = []
  if (report.sha !== identity.sha || report.repo !== identity.repo ||
      report.requirements.length !== catalogue.requirements.length) blockers.push('report-identity')
  for (const [index, expected] of catalogue.requirements.entries()) {
    const row = report.requirements[index]
    if (row?.id !== expected.id || row.evidence.length !== expected.evidence.length ||
        expected.evidence.some((item, n) => item.check !== row.evidence[n].check ||
          item.document !== row.evidence[n].document)) blockers.push('catalogue-' + expected.id)
  }
  for (const row of report.requirements) {
    for (const item of row.evidence.filter(entry => entry.check)) {
      const age = now.getTime() - Date.parse(item.completedAt)
      if (!Number.isSafeInteger(item.checkId) || item.checkId <= 0 ||
          !Number.isFinite(age) || age < 0 || age >= 7 * 86400000) blockers.push(row.id + '-job')
    }
  }
  blockers.push(...preview(report.requirements, report.scans).blockers)
  const today = now.toISOString().slice(0, 10)
  try {
    for (const row of assess(operations, today)) if (row.status !== 'current') blockers.push(row.id + '-' + row.status)
  } catch {
    blockers.push('invalid-operations')
  }
  const { repo, sha, tag } = identity
  try {
    if (!authentic(bytes, signatures, keys)) throw new Error('Untrusted approval')
    const data = JSON.parse(bytes.toString('utf8'))
    if (data.schema !== 1 || !isReleaseRef('refs/tags/' + tag) || !/^[a-f0-9]{40}$/.test(sha) ||
        !repo || repo !== data.repo || sha !== data.sha || tag !== data.tag ||
        data.operationsDigest !== hash(JSON.stringify(operations))) blockers.push('binding')
    if (![data.manufacturer, data.address, data.coordinator].every(value =>
      typeof value === 'string' && value.trim().length >= 3 && !/[\r\n<>]/.test(value)) ||
      !validContact(data.contact) ||
      typeof data.website !== 'string' || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?$/i.test(data.website) ||
      notice !== userNotice(data)) blockers.push('user-information')
    blockers.push(...reviewErrors(data, now))
    for (const item of report.requirements.flatMap(row => row.evidence)) {
      for (const id of item.previousFailures ?? []) {
        const retest = data.retests?.[id]
        if (!approvedRecord(retest, data.issued, today) || retest.passedJob !== item.checkId ||
            retest.date < item.completedAt.slice(0, 10)) blockers.push('retest-' + id)
      }
    }
  } catch {
    blockers.push('signatures')
  }
  return { decision: blockers.length ? 'blocked' : 'approved', blockers }
}

export function userNotice(data) {
  const guide = readFileSync(new URL('./cra-user-information.md', import.meta.url), 'utf8')
  return [
    '# SteuerEule ' + data.tag, '',
    'Hersteller und Kontakt', '',
    data.manufacturer, '', data.address, '', data.contact, '', data.website, '',
    'Sicherheits-Support bis einschließlich ' + data.supportUntil + ' (UTC).', '',
    ...(data.scope === 'inside' ? ['EU-Konformitätserklärung', '', data.declaration, ''] : []),
    guide,
  ].join('\n')
}
