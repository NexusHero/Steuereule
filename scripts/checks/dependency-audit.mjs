#!/usr/bin/env node
// Fails on high/critical advisories in any dependency of the lockfile (`pnpm audit`), development ones included:
// build and test tooling runs with the repository's secrets in CI and on every developer's machine.
//
// An advisory is accepted only when EVERY dependency path it was found on matches a rule in
// ALLOWLIST below. A rule has a reason and an expiry date; an expired rule fails the check, so an
// exception cannot outlive the review that granted it. Fix first (parent upgrade or
// `pnpm.overrides` in the root package.json), allowlist only what cannot be fixed.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const ALLOWLIST = []

/** What `pnpm audit` is asked. No `--prod`: a development dependency is audited like any other. */
export const AUDIT_ARGS = ['audit', '--json']

const BLOCKING = new Set(['high', 'critical'])

/** Pure: which advisories block, given an audit report and the day it is judged on. */
export function evaluate(report, today = new Date().toISOString().slice(0, 10), allowlist = ALLOWLIST) {
  const blocking = []
  const accepted = new Map()
  const expired = allowlist.filter((rule) => rule.expires < today)

  for (const advisory of Object.values(report.advisories ?? {})) {
    if (!BLOCKING.has(advisory.severity)) continue
    if (!hasPaths(advisory)) throw new Error('Incomplete dependency paths for blocking advisory')
    const paths = advisory.findings.flatMap((finding) => finding.paths)
    const open = paths.filter((path) => !allowlist.some((rule) => rule.expires >= today && rule.pattern.test(path)))
    if (open.length > 0) {
      blocking.push({ id: advisory.github_advisory_id, module: advisory.module_name, severity: advisory.severity, patched: advisory.patched_versions, path: open[0] })
    } else {
      for (const path of paths) {
        const rule = allowlist.find((candidate) => candidate.pattern.test(path))
        if (rule) accepted.set(rule.name, (accepted.get(rule.name) ?? 0) + 1)
      }
    }
  }
  return { blocking, accepted, expired }
}

/**
 * What the security report reads (scripts/ci/security-report.mjs): what blocked, what was accepted until when and
 * why, the expired rules, and the count of every advisory by severity as pnpm reports it (null when it reports none).
 */
export function resultRecord({ blocking, accepted, expired }, report, allowlist = ALLOWLIST) {
  const vulnerabilities = report.metadata?.vulnerabilities
  return {
    blocking,
    accepted: [...accepted].map(([name, paths]) => {
      const rule = allowlist.find((candidate) => candidate.name === name)
      return { name, paths, expires: rule?.expires, reason: rule?.reason }
    }),
    expired: expired.map((rule) => ({ name: rule.name, expires: rule.expires })),
    counts: vulnerabilities
      ? { critical: vulnerabilities.critical ?? 0, high: vulnerabilities.high ?? 0, moderate: vulnerabilities.moderate ?? 0, low: vulnerabilities.low ?? 0, info: vulnerabilities.info ?? 0 }
      : null,
  }
}

const emptyCounts = () => ({ critical: 0, high: 0, moderate: 0, low: 0, info: 0 })

function hasPaths(item) {
  return Array.isArray(item?.findings) && item.findings.length > 0 && item.findings.every(finding =>
    Array.isArray(finding?.paths) && finding.paths.length > 0 && finding.paths.every(path => typeof path === 'string' && path.trim().length > 0))
}

// pnpm reports one finding per affected version. Reconcile each tree before combining them.
// Otherwise a missing advisory or an empty list of paths can look like a fully allowlisted finding.
function checkedAudit(report, dir) {
  const invalid = new Error(`Invalid dependency audit for ${dir}`)
  const counts = report?.metadata?.vulnerabilities
  const entries = report?.advisories
  if (report?.error || !entries || typeof entries !== 'object' || Array.isArray(entries) || !counts) throw invalid
  const actual = emptyCounts()
  for (const item of Object.values(entries)) {
    if (!hasPaths(item) || !Object.keys(actual).includes(item.severity)) throw invalid
    actual[item.severity] += item.findings.length
  }
  if (Object.keys(counts).length !== Object.keys(actual).length) throw invalid
  // pnpm 10 filters details below "low" but keeps info in the registry totals.
  if (!Number.isSafeInteger(counts.info) || counts.info < 0) throw invalid
  if (actual.info === 0) actual.info = counts.info
  if (Object.keys(actual).some(level => actual[level] !== counts[level])) throw invalid
  return { counts, items: Object.values(entries) }
}

function readLockfile(read, dir) {
  const args = dir === '.' ? AUDIT_ARGS : ['--dir', dir, '--ignore-workspace', ...AUDIT_ARGS]
  try {
    return read(args)
  } catch (cause) {
    throw new Error(`Dependency audit failed for ${dir}/pnpm-lock.yaml`, { cause })
  }
}

// The store release CLI intentionally lives outside the workspace (ADR-0122).
// Preserve both dependency paths when the advisory is present in both lockfiles.
export function auditLockfiles(read) {
  const advisories = []
  const vulnerabilities = emptyCounts()
  for (const dir of ['.', 'tools/eas-cli']) {
    const { counts, items } = checkedAudit(readLockfile(read, dir), dir)
    for (const level of Object.keys(vulnerabilities)) vulnerabilities[level] += counts[level]
    for (const item of items) {
      const findings = item.findings.map(finding => ({
        ...finding,
        paths: finding.paths.map(path => dir === '.' ? path : dir + '>' + path.replace(/^\.>/, '')),
      }))
      advisories.push({ ...item, findings })
    }
  }
  return { advisories, metadata: { vulnerabilities } }
}

function readAudit(args) {
  // pnpm is the repository's own package manager, found on PATH like every other command of the pipeline; the
  // arguments are fixed and no shell is involved.
  const run = spawnSync('pnpm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) // NOSONAR javascript:S4036
  return parseAudit(run)
}

// pnpm audit --json exits with 1 exactly when it returns advisories.
export function parseAudit(run) {
  if (run.error || run.signal || ![0, 1].includes(run.status)) throw new Error('pnpm audit did not finish normally')
  let report
  try {
    report = JSON.parse(run.stdout)
  } catch {
    throw new Error('pnpm audit did not return JSON')
  }
  const entries = report?.advisories
  if (!entries || run.status !== Number(Object.keys(entries).length > 0)) throw new Error('Inconsistent pnpm audit result')
  return report
}

function main() {
  const report = auditLockfiles(readAudit)
  const evaluation = evaluate(report)
  const { blocking, accepted, expired } = evaluation
  // Written before the verdict, so the security report has the numbers of a red run too.
  if (process.env.DEPENDENCY_AUDIT_RESULT) writeFileSync(process.env.DEPENDENCY_AUDIT_RESULT, `${JSON.stringify(resultRecord(evaluation, report), null, 2)}\n`)
  for (const [name, count] of accepted) console.log(`accepted (${count} paths): ${name}`)
  for (const rule of expired) console.error(`allowlist rule expired ${rule.expires}: ${rule.name} — fix or renew with a new reason`)
  for (const item of blocking) {
    console.error(`${item.severity.toUpperCase()} ${item.id} ${item.module} (patched ${item.patched}) via ${item.path}`)
  }
  if (blocking.length > 0 || expired.length > 0) {
    console.error(`dependency-audit: ${blocking.length} blocking advisories, ${expired.length} expired rules.`)
    process.exit(1)
  }
  console.log('dependency-audit: no open high/critical advisories.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
