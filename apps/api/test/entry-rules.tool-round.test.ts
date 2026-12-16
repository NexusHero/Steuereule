// ADR-0093: the fixed rules as the tool round enforces them, whatever the model understood.
import { AIMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages'
import { type AdvisorTurnRequest, type CaseDigest } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { AdvisorGraphState, runToolRound } from '../src/ki/advisor-tool-round.js'

const digest: CaseDigest = {
  taxYear: 2025,
  filingStatus: 'einzel',
  lstbPersonA: { grossWageEur: null, wageTaxEur: null, socialSecurityEur: null },
  crossBorder: { isCrossBorderCh: true, grossWageChf: null, withholdingTaxChf: null, pillar3aChf: null, healthInsuranceChf: null, dailySicknessBenefitChf: null, nonReturnDays: null },
  commuteAndWorkdays: { workdays: 220, homeOfficeAnswer: null, homeOfficeDays: 0, distanceKm: null },
  catalogExpenses: { hasTraining: false, relocationCostsEur: null, donationsEur: null, selfPaidKvPvEur: null, riesterEur: null, doubleHouseholdRentEur: null },
  childrenCount: 0,
  rentalObjectsCount: 0,
  capitalGainEur: null,
  priorYearComparison: { donationsEur: null },
  openOwlHints: [],
  printoutMissingFields: [],
  estimatedRefundEur: null,
}

const draft = (args: Record<string, unknown>) => ({ name: 'stage_field_draft', args: { label: 'Eintrag', reason: 'Vom Nutzer genannt', sourceId: 'estg-9-1', ...args } })
const path = (field: string, newValue: string) => ({ screen: 'chLohnausweis', field, newValue, label: `Weg ${newValue}`, reason: 'x' })

async function round(calls: { name: string; args: Record<string, unknown> }[], over: Partial<AdvisorTurnRequest> = {}) {
  let n = 0
  const state = {
    ...({} as typeof AdvisorGraphState.State),
    messages: [new AIMessage({ content: '', tool_calls: calls.map((c, i) => ({ ...c, id: `c${i}`, type: 'tool_call' as const })) })] as BaseMessage[],
    toolRounds: 0, pendingActions: [], rejectedDrafts: [], pendingTwoPaths: null, choices: [], questionRound: null, situationSuggestions: [], noteChanges: [], sources: [],
  }
  const update = await runToolRound(state, undefined, { message: 'x', digest, ...over }, () => `act-${++n}`)
  const answers = update.messages.filter((m): m is ToolMessage => m instanceof ToolMessage).map((m) => JSON.parse(m.content as string) as { ok: boolean; error?: string; mustAsk?: string[] })
  const drafts = update.pendingActions.filter((a) => !(a.screen === 'interview' && ['job', 'ausland'].includes(a.field)))
  return { update, answers, drafts }
}

describe('fixed rules in the tool round (ADR-0093)', () => {
  it('asks the model to clarify a workday conflict without staging the invalid field', async () => {
    const { answers, drafts } = await round([draft({ screen: 'commute', field: 'homeOfficeDays', newValue: '120' })], {
      previewEffect: async () => ({ kind: 'conflict', hint: 'Bitte Fahrtage prüfen.' }),
    })
    expect(answers).toEqual([{ ok: false, error: 'Bitte Fahrtage prüfen.' }])
    expect(drafts).toHaveLength(0)
  })

  it.each([false, true])('directs a distance correction to the printing mask, stored route: %s', async stored => {
    const { answers, drafts } = await round([draft({ screen: 'interview', field: 'weg', newValue: '120' })], {
      digest: stored ? { ...digest, commuteAndWorkdays: { ...digest.commuteAndWorkdays, storedWays: 1 } } : digest,
    })
    expect(answers[0]?.error).toContain('commute.oneWayKm')
    expect(drafts).toHaveLength(0)
  })

  it('makes no draft for a family allowance on the wage until Ziffer 8 is confirmed to contain it', async () => {
    const { answers, drafts, update } = await round([draft({ screen: 'chLohnausweis', field: 'familienzulagenChf', newValue: '2400' })])
    expect(drafts).toHaveLength(0)
    expect(answers[0]).toMatchObject({ ok: false })
    expect(answers[0]!.error).toContain('CONFIRMATION_REQUIRED')
    expect(answers[0]!.error).toContain('Ziffer 8')
    // A question for the user, not a failure the answer has to admit.
    expect(update.rejectedDrafts).toHaveLength(0)
  })

  it('takes the allowance with the confirmation as a companion field', async () => {
    const { drafts } = await round([draft({ screen: 'chLohnausweis', field: 'familienzulagenChf', newValue: '2400', companionFields: { familienzulagenImBruttolohn: 'ja' } })])
    expect(drafts).toEqual([expect.objectContaining({ field: 'familienzulagenChf', newValue: '2400', companionFields: { familienzulagenImBruttolohn: 'true' } })])
  })

  it('takes paid-out Krankentaggeld only as two paths, with both treatments', async () => {
    const single = await round([draft({ screen: 'chLohnausweis', field: 'steuerfreiesKrankentaggeldChf', newValue: '2900' })])
    expect(single.drafts).toHaveLength(0)
    expect(single.answers[0]!.error).toContain('TWO_PATHS_REQUIRED')

    const offer = { name: 'propose_two_paths', args: { title: 'Krankentaggeld in Ziffer 8?', sourceId: 'estg-9-1', safePath: path('steuerfreiesKrankentaggeldChf', '0'), maxPath: path('steuerfreiesKrankentaggeldChf', '2900') } }
    const unresolved = await round([offer])
    expect(unresolved.answers[0]!.error).toContain('CONFIRMATION_REQUIRED')
    const entitlement = draft({ screen: 'chLohnausweis', field: 'taggeldQuelle', newValue: 'eigenerAnspruch' })
    const both = await round([entitlement, offer])
    expect(both.answers[1]).toMatchObject({ ok: true })
    expect(both.update.pendingTwoPaths).toMatchObject({ safePath: { newValue: '0' }, maxPath: { newValue: '2900' } })
  })

  it.each(['mutterschaftIv', 'eigenerAnspruch', 'eigenerAnteil'])('uses a stored %s only for the person who supplied it', async dailyBenefitSource => {
    const offer = { name: 'propose_two_paths', args: { title: 'Taggeld', sourceId: 'estg-9-1', safePath: path('steuerfreiesKrankentaggeldChf', '0'), maxPath: path('steuerfreiesKrankentaggeldChf', '2900') } }
    const stored = { ...digest, crossBorder: { ...digest.crossBorder, dailyBenefitSource } }
    expect((await round([offer], { digest: stored })).update.pendingTwoPaths).toBeTruthy()
    const newer = draft({ screen: 'chLohnausweis', field: 'taggeldQuelle', newValue: 'arbeitgeberAnspruch' })
    expect((await round([newer, offer], { digest: stored })).update.pendingTwoPaths).toBeFalsy()
  })

  it('does not borrow a claim from the other spouse or compare alternatives for different people', async () => {
    const household = { personB: { handle: 'Person B', recordable: true, figures: null } }
    const claim = draft({ screen: 'chLohnausweis', field: 'taggeldQuelle', newValue: 'eigenerAnspruch', person: 'A' })
    const option = (person: string, value: string) => ({ ...path('steuerfreiesKrankentaggeldChf', value), person })
    for (const person of ['A', 'B']) {
      const offer = { name: 'propose_two_paths', args: { title: 'Taggeld', sourceId: 'estg-9-1', safePath: option(person, '0'), maxPath: option('B', '2000') } }
      const result = await round([claim, offer], { household })
      expect(result.answers[0]).toMatchObject({ ok: true })
      expect(result.answers[1]!.error).toContain(person === 'A' ? 'PERSON_MISMATCH' : 'CONFIRMATION_REQUIRED')
      expect(result.update.pendingTwoPaths).toBeFalsy()
    }
  })

  it('takes a paid-out accident benefit (UVG/SUVA) only as two paths on its own field', async () => {
    const single = await round([draft({ screen: 'chLohnausweis', field: 'steuerfreiesUnfalltaggeldChf', newValue: '2250' })])
    expect(single.drafts).toHaveLength(0)
    expect(single.answers[0]!.error).toContain('TWO_PATHS_REQUIRED')

    const both = await round([
      { name: 'propose_two_paths', args: { title: 'Unfalltaggeld in Ziffer 8?', sourceId: 'estg-9-1', safePath: path('steuerfreiesUnfalltaggeldChf', '0'), maxPath: path('steuerfreiesUnfalltaggeldChf', '2250') } },
    ])
    expect(both.answers[0]).toMatchObject({ ok: true })
    expect(both.update.pendingTwoPaths).toMatchObject({ safePath: { field: 'steuerfreiesUnfalltaggeldChf', newValue: '0' }, maxPath: { field: 'steuerfreiesUnfalltaggeldChf', newValue: '2250' } })
  })

  it('makes no capital-income draft from the amount of an exemption order', async () => {
    const message = 'Gemeinsames Depot, Freistellungsaufträge zusammen 2.000 €.'
    const { drafts, answers, update } = await round([draft({ screen: 'kapital', field: 'kapitalertraege', newValue: '2000', reason: 'Erträge in Höhe des Freistellungsauftrags' })], { message })
    expect(drafts).toHaveLength(0)
    expect(answers[0]!.error).toContain('EXEMPTION_NOT_INCOME')
    expect(update.rejectedDrafts).toHaveLength(0)
  })

  it('stages prepayments from the amount alone and sets the gate itself', async () => {
    const { drafts } = await round([draft({ screen: 'interview', field: 'vorauszahlungen-betrag', newValue: '4.800 Euro' })])
    expect(drafts).toEqual([expect.objectContaining({ field: 'vorauszahlungen-betrag', newValue: '4800', companionFields: { 'vorauszahlungen-gate': 'Ja' } })])
  })

  it('tells the model to ask for Zeile 24 and for the shortest route', async () => {
    const { answers, drafts } = await round([
      draft({ screen: 'lstb', field: 'kvArbeitnehmer', newValue: '3100', companionFields: { rvArbeitnehmer: '6150', pvArbeitnehmer: '640', avArbeitnehmer: '520' } }),
      draft({ screen: 'commute', field: 'oneWayKm', newValue: '30', companionFields: { travelDays: '205', transport: 'pkw' } }),
    ])
    expect(drafts).toHaveLength(2)
    expect(answers[0]!.mustAsk?.join(' ')).toContain('Zeile 24')
    expect(answers[1]!.mustAsk?.join(' ')).toContain('kürzeste Straßenverbindung')
  })

  it('takes a negative Ziffer 7', async () => {
    const { drafts } = await round([draft({ screen: 'chLohnausweis', field: 'andere-leistungen', newValue: '-75' })])
    expect(drafts).toEqual([expect.objectContaining({ field: 'andere-leistungen', newValue: '-75' })])
  })

  it('does not answer „Weitere Einkünfte“ with „Nein“ when the user named a deposit account with exemption orders', async () => {
    const message = 'Kapitalerträge: gemeinsames Depot bei einer deutschen Bank, Freistellungsaufträge zusammen 1.600 Euro; Vermietung haben wir nicht.'
    const refused = await round([draft({ screen: 'interview', field: 'einkuenfte', newValue: 'Nein', reason: 'Im Rahmen des Freistellungsauftrags' })], { message })
    expect(refused.drafts).toHaveLength(0)
    expect(refused.answers[0]!.error).toContain('CONFIRMATION_REQUIRED')
    expect(refused.answers[0]!.error).toContain('kapital.kapitalertraege')

    const recorded = await round([draft({ screen: 'interview', field: 'einkuenfte', newValue: 'Kapitalerträge' })], { message })
    expect(recorded.drafts).toEqual([expect.objectContaining({ field: 'einkuenfte', newValue: 'Kapitalerträge' })])
    const none = await round([draft({ screen: 'interview', field: 'einkuenfte', newValue: 'Nein', reason: 'Nutzer verneint' })], { message: 'Kapitalerträge hatten wir nicht, Vermietung auch nicht.' })
    expect(none.drafts).toEqual([expect.objectContaining({ field: 'einkuenfte', newValue: 'Nein' })])
  })

  it('tells the model to ask for the paid-out sickness benefit, the craftsman conditions and the donation year', async () => {
    const { answers } = await round([
      draft({ screen: 'chLohnausweis', field: 'bruttolohn-total', newValue: '98000' }),
      draft({ screen: 'interview', field: 'haushalt-handwerker-betrag', newValue: '1400' }),
      draft({ screen: 'interview', field: 'spenden-betrag', newValue: '300' }),
    ])
    expect(answers.map((a) => a.ok)).toEqual([true, true, true])
    expect(answers[0]!.mustAsk?.join(' ')).toContain('Krankentaggeld')
    expect(answers[1]!.mustAsk?.join(' ')).toContain('Überweisung')
    expect(answers[2]!.mustAsk?.join(' ')).toContain('gezahlt')
  })
})
