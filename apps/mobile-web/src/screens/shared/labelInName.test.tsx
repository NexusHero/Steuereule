import { describe, expect, it } from 'vitest'
import { labelInName } from './labelInName'

describe('labelInName (WCAG 2.5.3)', () => {
  it('keeps a label that already holds the visible words', () => {
    expect(labelInName('Bescheid prüfen', 'Bescheid')).toBe('Bescheid prüfen')
    expect(labelInName('Kapital & Depot', 'Kapital')).toBe('Kapital & Depot')
  })

  it('puts the visible words first where the label lacks them, also as part of a longer word', () => {
    expect(labelInName('Steuererklärung ausdrucken', 'Ausdruck')).toBe('Ausdruck: Steuererklärung ausdrucken')
    expect(labelInName('Feiertage am Arbeitsort', 'Bayern')).toBe('Bayern: Feiertage am Arbeitsort')
  })

  it('wants the words in their order, side by side', () => {
    expect(labelInName('Kanton oder Bundesland', 'Bundesland oder Kanton')).toBe('Bundesland oder Kanton: Kanton oder Bundesland')
  })
})
