import { asCents, centsFromEuro } from '@steuereule/core'
// ADR-0120: when the user confirms an owl draft, the server computes the effect itself with the preview of the
// card and stores it, and only when it is computed. No value of the client goes in.
import type { AdvisorPreviewEffect } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import type { AdvisorEffectPreviewer } from '../src/advisor/advisor-effect-previewer.js'
import { OwlEffectRecorder } from '../src/advisor/owl-effect-recorder.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'
import { FakeOwlEffectRepository } from './fakes/fake-owl-effect.repository.js'

const USER = 'user-owl-effect'
const YEAR = 2024
const RULES = { mode: 'deterministic_fallback', provider: 'deterministic' } as const

function setup(preview: { current: AdvisorPreviewEffect | undefined }) {
  const repository = new FakeOwlEffectRepository()
  // The previewer of the card, here answering what the test says the estimate says.
  // The range runs ten euros either side of the card's one figure, so the test can tell the two apart.
  const previewer = {
    previewEffectFor: () => (preview.current === undefined ? undefined : async () => preview.current!),
    previewEffectRangeFor: () =>
      preview.current === undefined ? undefined : async () => (preview.current!.kind === 'computed' ? { kind: 'computed' as const, from: centsFromEuro(preview.current!.deltaEur - 10), to: centsFromEuro(preview.current!.deltaEur + 10) } : { kind: 'not-computable' as const, hint: preview.current!.hint }),
  } as unknown as AdvisorEffectPreviewer
  const kit = buildAdvisorTestKit(undefined, undefined, { effects: new OwlEffectRecorder(repository, previewer) })
  // The card's own preview is the one the staging uses; the same answer, until the test changes it.
  kit.caseDigest.previewEffectFor = previewer.previewEffectFor.bind(previewer)
  return { kit, repository }
}

const stage = (kit: ReturnType<typeof buildAdvisorTestKit>) =>
  kit.service.stageReceiptProposal(USER, YEAR, { screen: 'interview', field: 'spenden-betrag', newValue: '300', label: 'Spende', reason: 'Vom Beleg gelesen', sourceId: 'estg-10b', summaryText: 'Spende gelesen.', engine: RULES })

describe('the owl’s effect of a confirmed draft', () => {
  it('is recomputed on confirmation, not taken from the card, and stored with year, field and day', async () => {
    const preview = { current: { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 205, deltaEur: 205 } as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    const { action } = await stage(kit)
    expect(action.deltaEur).toBe(20500)
    // The estimate moved between the card and the confirmation: the stored figure is the one of the confirmation.
    preview.current = { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 180, deltaEur: 180 }
    await kit.service.applyAction(USER, YEAR, action.actionId)
    expect(repository.rows).toEqual([{ userId: USER, taxYear: YEAR, actionId: expect.any(String), fieldKey: 'interview.spenden-betrag', effectFromCent: asCents(17000), effectToCent: asCents(19000), confirmedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }])
  })

  it('is not stored when the estimate cannot name it', async () => {
    const preview = { current: { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 10, deltaEur: 10 } as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    const { action } = await stage(kit)
    preview.current = { kind: 'not-computable', hint: 'später' }
    await kit.service.applyAction(USER, YEAR, action.actionId)
    expect(repository.rows).toEqual([])
  })

  it('is not stored where no preview exists (no transaction behind the digest)', async () => {
    const preview = { current: undefined as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    const { action } = await stage(kit)
    await kit.service.applyAction(USER, YEAR, action.actionId)
    expect(repository.rows).toEqual([])
  })

  it('is not stored when the confirmation fails', async () => {
    const preview = { current: { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 10, deltaEur: 10 } as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    await expect(kit.service.applyAction(USER, YEAR, 'does-not-exist')).rejects.toBeDefined()
    expect(repository.rows).toEqual([])
  })

  it('is removed when the user undoes the draft, and recorded once again by a re-apply', async () => {
    const preview = { current: { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 90, deltaEur: 90 } as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    const { action } = await stage(kit)
    await kit.service.applyAction(USER, YEAR, action.actionId)
    expect(repository.rows).toHaveLength(1)
    expect(repository.rows[0]!.actionId).toBe(action.actionId)
    await kit.service.undoAction(USER, YEAR, action.actionId)
    expect(repository.rows).toEqual([])
    preview.current = { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 70, deltaEur: 70 }
    await kit.service.applyAction(USER, YEAR, action.actionId)
    expect(repository.rows.map((r) => [r.effectFromCent, r.effectToCent])).toEqual([[6000, 8000]])
  })

  it('is not touched by another user’s undo', async () => {
    const preview = { current: { kind: 'computed', beforeRefundEur: 0, afterRefundEur: 90, deltaEur: 90 } as AdvisorPreviewEffect | undefined }
    const { kit, repository } = setup(preview)
    const { action } = await stage(kit)
    await kit.service.applyAction(USER, YEAR, action.actionId)
    await expect(kit.service.undoAction('someone-else', YEAR, action.actionId)).rejects.toBeDefined()
    await repository.removeForAction('someone-else', action.actionId)
    expect(repository.rows).toHaveLength(1)
  })
})
