import { describe, expect, it } from 'vitest'
import { yearChoiceQuestion } from '@steuereule/core'
import { checkProposalValue } from '../src/ki/tools/expense-source.js'
import { SAMPLE_DIGEST } from './fixtures/sample-digest.js'

describe('the expense behind a chat proposal', () => {
  const prior = 'Spenden für 2024 und 2025 eintragen. Im Jahr 2024 habe ich 245,39 EUR gespendet, im Jahr 2025 waren es 175,51 EUR.'
  function confirm(taxYear: number, proposed: string, source = prior, question = yearChoiceQuestion(taxYear)) {
    return checkProposalValue({
      message: 'Nur das aktive Jahr. Bitte die Spende als Entwurf vorbereiten.',
      digest: { ...SAMPLE_DIGEST, taxYear },
      history: [{ role: 'user', content: source }, { role: 'assistant', content: question }],
    }, 'interview', 'spenden-betrag', proposed)
  }

  it('distinguishes the two years regardless of which one is active and blocks the other amount', () => {
    expect(confirm(2024, '245').check).toEqual({ ok: true, value: '246' })
    expect(confirm(2025, '175').check).toEqual({ ok: true, value: '176' })
    expect(confirm(2024, '176').check.ok).toBe(false)
    expect(confirm(2025, '246').check.ok).toBe(false)
    expect(confirm(2024, '245,39 EUR').note).toMatch(/245,39.*246/)
    expect(confirm(2024, '245 CHF').check.ok).toBe(false)
  })

  it('never restores cents from an unrelated answer, duplicate year or incompatible currency', () => {
    expect(confirm(2024, '245', prior, 'Welche Spende?').note).toBeUndefined()
    expect(confirm(2024, '245', prior.replace('Jahr 2025', 'Jahr 2024')).note).toBeUndefined()
    expect(confirm(2024, '245', prior.replace('245,39 EUR', '245,39 CHF')).note).toBeUndefined()
  })

  it('does not replace a net amount with a reimbursed or recurring expense', () => {
    for (const message of ['Fortbildung 245,39 EUR mit Zuschuss', 'Monatlich 245,39 EUR für einen Fortbildungskurs']) {
      const result = checkProposalValue({ message, digest: SAMPLE_DIGEST }, 'interview', 'fortbildung-kosten', '198')
      expect(result.check).toEqual({ ok: true, value: '198' })
    }
  })
})
