import { readMeta } from '../src/common/draft-money.js'
import { describe, expect, it } from 'vitest'
import type { AdvisorActionProposal, AdvisorMessageMeta } from '@steuereule/core'
import { InMemoryAdvisorRepository } from '../src/advisor/advisor.repository.js'
import type { AdvisorCaseDigest } from '../src/advisor/advisor-case-digest.js'
import type { AdvisorDrafts } from '../src/advisor/advisor-drafts.js'
import { combinationDrafts, periodsApart, type ExistingAmount } from '../src/advisor/staging/document-amounts.js'
import { DocumentDraftLookup } from '../src/advisor/staging/document-draft-lookup.js'
import { StagedMessageWriter } from '../src/advisor/staging/staged-message-writer.js'
import type { ConfirmationService } from '../src/confirmation/confirmation.service.js'
import type { OwlModeService } from '../src/owl-mode/owl-mode.service.js'

const USER = 'u1'
const YEAR = 2025

function draft(over: Partial<AdvisorActionProposal>): AdvisorActionProposal {
  return {
    actionId: over.actionId ?? 'a1',
    status: 'pending',
    screen: 'interview',
    field: 'spenden-betrag',
    instance: null,
    label: 'Spenden',
    previousValue: null,
    expectedPreviousValue: null,
    newValue: '100',
    beforeRefundEur: 0,
    afterRefundEur: 0,
    deltaEur: 0,
    reason: 'Vom Beleg gelesen',
    sourceId: 'estg-10b',
    paragraph: '§ 10b EStG',
    ...over,
  }
}

describe('StagedMessageWriter: the steps every document staging shares', () => {
  function setup() {
    const steps: string[] = []
    const repo = new InMemoryAdvisorRepository()
    let enabled = false
    const owlMode = {
      getSetting: async () => ({ enabled }),
      setSetting: async (_u: string, on: boolean) => {
        steps.push(`owl:${on}`)
        enabled = on
      },
    } as unknown as OwlModeService
    const drafts = {
      enrichDraftsWithRawBaseline: async (_u: string, _y: number, meta: AdvisorMessageMeta) => (steps.push('enrich'), meta),
      collectPendingTargetKeys: () => (steps.push('collect'), ['interview.spenden-betrag']),
      supersedePendingDraftsForSameTargets: async () => {
        steps.push('supersede')
      },
    } as unknown as AdvisorDrafts
    const caseDigest = { previewEffectFor: () => (steps.push('estimate'), undefined) } as unknown as AdvisorCaseDigest
    return { steps, repo, writer: new StagedMessageWriter(repo, owlMode, drafts, caseDigest) }
  }

  it('turns the owl mode on once, and leaves it alone when it is on', async () => {
    const { steps, writer } = setup()
    await writer.ensureOwlModeOn(USER)
    await writer.ensureOwlModeOn(USER)
    expect(steps).toEqual(['owl:true'])
  })

  it('enriches, asks the estimate only when told, supersedes, then stores the message with the engine', async () => {
    const { steps, repo, writer } = setup()
    const engine = { kind: 'deterministic' } as never
    const plain = await writer.publish(USER, YEAR, { sources: ['estg-10b'], action: draft({}) }, { content: 'Gelesen.', engine, estimateEffects: false, checkPii: true })
    expect(steps).toEqual(['enrich', 'collect', 'supersede'])
    steps.length = 0
    await writer.publish(USER, YEAR, { sources: ['estg-10b'], action: draft({ actionId: 'a2' }) }, { content: 'Gelesen.', engine, estimateEffects: true, checkPii: false })
    expect(steps).toEqual(['enrich', 'estimate', 'collect', 'supersede'])
    expect(plain.message.content).toBe('Gelesen.')
    const stored = await repo.listForUserAndYear(USER, YEAR)
    expect(stored).toHaveLength(2)
    expect(stored[0]!.meta).toMatchObject({ engine, action: { actionId: 'a1' } })
  })

  it('refuses meta with personal data when the check is on, before anything is stored', async () => {
    const { repo, writer } = setup()
    // The well-known example IBAN of the German banking association, not a real account.
    await expect(writer.publish(USER, YEAR, { sources: ['estg-10b'], action: draft({ newValue: 'DE89370400440532013000' }) }, { content: 'x', engine: {} as never, estimateEffects: false, checkPii: true })).rejects.toThrow('PII boundary')
    expect(await repo.listForUserAndYear(USER, YEAR)).toHaveLength(0)
  })
})

describe('DocumentDraftLookup', () => {
  const target = { screen: 'interview' as const, field: 'spenden-betrag' }

  async function withDrafts(actions: AdvisorActionProposal[], stored: { value: string | null; receiptId: string | null } = { value: null, receiptId: null }) {
    const repo = new InMemoryAdvisorRepository()
    await repo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'x', meta: readMeta({ sources: ['estg-10b'], actions }) })
    const confirmation = { valueWithSource: async () => stored } as unknown as ConfirmationService
    return new DocumentDraftLookup(repo, confirmation)
  }

  it('meets the waiting draft first, and tells this document from another', async () => {
    const lookup = await withDrafts([draft({ newValue: '100', receiptId: 'r1', countedItems: [{ ref: 'r1', amountKey: 'k1' }] })])
    expect(await lookup.existingAmount(USER, YEAR, USER, target, 'r1')).toMatchObject({ value: '100', source: 'thisDocument', fromDocument: true })
    expect(await lookup.existingAmount(USER, YEAR, USER, target, 'r2')).toMatchObject({ value: '100', source: 'other' })
  })

  it('falls back to the stored value, and to none without one', async () => {
    expect(await (await withDrafts([], { value: '250', receiptId: null })).existingAmount(USER, YEAR, USER, target, null)).toMatchObject({ value: '250', source: 'other', fromDocument: false })
    expect(await (await withDrafts([])).existingAmount(USER, YEAR, USER, target, null)).toMatchObject({ value: null, source: 'none' })
  })

  it('counts the items of applied drafts and of the one waiting, not of a replaced alternative', async () => {
    const lookup = await withDrafts([
      draft({ actionId: 'a', status: 'applied', countedItems: [{ ref: null, amountKey: 'f1' }] }),
      draft({ actionId: 'b', status: 'pending', combination: 'replace', countedItems: [{ ref: null, amountKey: 'f9' }] }),
      draft({ actionId: 'c', status: 'pending', countedItems: [{ ref: null, amountKey: 'f2' }] }),
    ])
    expect((await lookup.countedReceiptItems(USER, YEAR, target)).map((item) => item.amountKey)).toEqual(['f1', 'f2'])
  })
})

describe('document amounts', () => {
  const existing: ExistingAmount = { value: '300', source: 'other', fromDocument: true, counted: [], marks: [] }

  it('offers „zusätzlich“ and „ersetzen“ as alternatives of one group', () => {
    let n = 0
    const make = (value: string, extra: Partial<AdvisorActionProposal> = {}) => draft({ actionId: `x${++n}`, newValue: value, ...extra })
    const [add, replace] = combinationDrafts(make, 'Spenden', existing, '200', undefined)
    expect(add).toMatchObject({ newValue: '500', combination: 'add', alternativeGroup: 'combine:x1' })
    expect(replace).toMatchObject({ newValue: '200', combination: 'replace', alternativeGroup: 'combine:x1' })
  })

  it('treats two statements as apart only when both periods are known and do not overlap', () => {
    const first = [{ period: '01.01.2025 - 30.06.2025' }] as never
    expect(periodsApart(first, [{ period: '01.07.2025 - 31.12.2025' }] as never)).toBe(true)
    expect(periodsApart(first, [{ period: '01.06.2025 - 31.12.2025' }] as never)).toBe(false)
    for (const period of ['01.07.2024 - 31.12.2024', '31.12.2025 - 01.07.2025', '01.07.2025 - 31.11.2025', '01.07.2025 - 31.01.2026']) {
      expect(periodsApart(first, [{ period }] as never, 2025)).toBe(false)
    }
    expect(periodsApart(first, [{}] as never)).toBe(false)
    expect(periodsApart([], [{ period: '01.07.2025 - 31.12.2025' }] as never)).toBe(false)
  })
})
