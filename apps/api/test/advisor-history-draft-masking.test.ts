import { readMeta } from '../src/common/draft-money.js'
// ADR-0091: without the consent to personal data the model reads the history masked again on every read. An
// answer's drafts are part of that history: each one is appended as „[Vorschlag „label“ → value: status]“.
// A draft made while the consent stood (a first name, a birthdate, an address, the religion) must not carry
// its value to the model after the consent was withdrawn.
import { buildAdvisorHistory, type AdvisorActionProposal, type AdvisorMessageMeta } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { historySources } from '../src/advisor/advisor-shared.js'
import type { AdvisorChatMessageRecord } from '../src/advisor/advisor.repository.js'

const draft = (screen: string, field: string, label: string, newValue: string): AdvisorActionProposal =>
  ({ actionId: `${screen}-${field}`, status: 'applied', screen, field, instance: null, label, previousValue: null, newValue, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0 }) as unknown as AdvisorActionProposal

const answer = (meta: AdvisorMessageMeta): AdvisorChatMessageRecord =>
  ({ role: 'assistant', content: 'Ich habe es vorbereitet.', meta: readMeta(meta), status: 'complete' }) as unknown as AdvisorChatMessageRecord

const KNOWN_NAMES = ['Erika', 'Mustermann', 'Lena']

const personalDrafts: AdvisorMessageMeta = {
  action: draft('profil', 'firstName', 'Vorname', 'Erika'),
  actions: [
    draft('stammdaten', 'geburtsdatum', 'Geburtsdatum', '1964-08-12'),
    draft('stammdaten', 'strasse', 'Straße', 'Am Hang'),
    draft('stammdaten', 'religion', 'Religion', 'rk'),
    draft('kind', 'firstName', 'Kind Lena: Vorname', 'Lena'),
  ],
}

function historyText(meta: AdvisorMessageMeta, consent: boolean): string {
  const history = buildAdvisorHistory(historySources([answer(meta)], KNOWN_NAMES, [], consent))
  return history.map((entry) => entry.content).join('\n')
}

describe('drafts in the history the model reads (ADR-0091)', () => {
  it('carry no value of a personal field once the consent is missing', () => {
    const text = historyText(personalDrafts, false)
    for (const value of ['Erika', '1964-08-12', 'Am Hang', '→ rk', 'Lena']) expect(text, value).not.toContain(value)
    // The model still learns that the draft existed and what became of it.
    expect(text).toContain('[Vorschlag „Vorname“ → [GESCHÜTZT]: übernommen]')
    expect(text).toContain('[Vorschlag „Geburtsdatum“ → [GESCHÜTZT]: übernommen]')
  })

  it('carry no known name in the label or the value of any other field', () => {
    const text = historyText({ action: draft('interview', 'spenden-betrag', 'Spende von Erika Mustermann', '120') }, false)
    expect(text).not.toMatch(/Erika|Mustermann/)
    expect(text).toContain('→ 120: übernommen]')
  })

  it('covers both paths of a comparison', () => {
    const twoPaths = { safePath: draft('profil', 'lastName', 'Nachname', 'Mustermann'), maxPath: draft('stammdaten', 'wohnort', 'Ort', 'Köln') } as unknown as NonNullable<AdvisorMessageMeta['twoPaths']>
    const text = historyText({ twoPaths }, false)
    expect(text).not.toMatch(/Mustermann|Köln/)
  })

  it('go as written with the consent', () => {
    const text = historyText(personalDrafts, true)
    expect(text).toContain('[Vorschlag „Vorname“ → Erika: übernommen]')
    expect(text).toContain('[Vorschlag „Geburtsdatum“ → 1964-08-12: übernommen]')
  })

  it('leaves the stored record untouched', () => {
    historySources([answer(personalDrafts)], KNOWN_NAMES, [], false)
    expect(personalDrafts.action!.newValue).toBe('Erika')
  })
})
