import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RULE_EVIDENCE, RULE_EVIDENCE_LEVELS, isConfirmedLevel, ruleEvidenceById, unconfirmedRules } from './rule-evidence'

const REPO_ROOT = resolve(__dirname, '../../../..')

describe('rule evidence register (ADR-0125)', () => {
  it('has unique ids and only known levels', () => {
    expect(new Set(RULE_EVIDENCE.map((r) => r.id)).size).toBe(RULE_EVIDENCE.length)
    for (const r of RULE_EVIDENCE) expect(RULE_EVIDENCE_LEVELS).toContain(r.level)
  })

  it('points only at files that exist', () => {
    const missing = RULE_EVIDENCE.flatMap((r) => [...r.pinnedBy, ...r.documentedIn].filter((p) => !existsSync(resolve(REPO_ROOT, p))).map((p) => `${r.id}: ${p}`))
    expect(missing).toEqual([])
  })

  it('pins every rule by at least one test or fixture and documents it', () => {
    for (const r of RULE_EVIDENCE) {
      expect(r.pinnedBy.length, r.id).toBeGreaterThan(0)
      expect(r.documentedIn.length, r.id).toBeGreaterThan(0)
    }
  })

  it('says what would confirm every rule that is not confirmed', () => {
    for (const r of RULE_EVIDENCE) if (!isConfirmedLevel(r.level)) expect(r.toConfirm, r.id).toBeTruthy()
  })

  it('flags the Taggeld source as unconfirmed, and counts the NBU other half as an administrative instruction', () => {
    const ids = unconfirmedRules(RULE_EVIDENCE.map((r) => r.id)).map((r) => r.id)
    expect(ids).toContain('taggeld-source-employer-pay')
    expect(ids).not.toContain('nbuv-other-half-work-expenses')
    expect(ruleEvidenceById('nbuv-other-half-work-expenses')?.level).toBe('verwaltungsanweisung')
    expect(ruleEvidenceById('tariff-32a')?.level).toBe('bmf-beispiel')
    expect(ruleEvidenceById('nope')).toBeUndefined()
  })

  it('names tests that really contain the cited rules', async () => {
    const { readFileSync } = await import('node:fs')
    const nbu = readFileSync(resolve(REPO_ROOT, 'packages/core/src/domains/n-gre.test.ts'), 'utf8')
    expect(nbu).toContain('other half of the NBUV into the Werbungskosten')
  })
})
