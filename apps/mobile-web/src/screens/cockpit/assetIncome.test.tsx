import { screen } from '@testing-library/react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { describe, expect, it } from 'vitest'
import { renderWithQuery } from '../../../test/test-render'
import { APP_NS } from '../../i18n/resources'
import { renderAssetIncome, NumericHero } from './CockpitHero'
import { makeStyles } from './CockpitScreen.styles'
import type { TileFacts } from '../shared/tiles'

function Income({ facts }: { facts: Partial<TileFacts> }) {
  return renderAssetIncome(facts as TileFacts, useTranslation(APP_NS).t, makeStyles(useTheme()))
}

describe('income overview without an estimate', () => {
  it('keeps rent before expenses separate from investment income and distinguishes open from zero', () => {
    const facts = {
      capital: { kapitalertraege: { kind: 'erfasst', value: 4280.35 } },
      rental: { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 0 } }, { id: 'two', mieteinnahmen: { kind: 'offen' } }] },
    } as unknown as TileFacts
    renderWithQuery(<Income facts={facts} />)
    expect(screen.getByText('Erfasste Kapitalerträge')).toBeTruthy()
    expect(screen.getByText(/4\.280,35/)).toBeTruthy()
    expect(screen.getAllByText(/Kaltmiete vor Kosten/)).toHaveLength(1)
    expect(screen.getByText(/^0,00/)).toBeTruthy()
  })
  it('keeps the original property number when the first is incomplete and uses a known street', () => {
    const facts = { rental: { properties: [
      { id: 'one', mieteinnahmen: { kind: 'offen' } },
      { id: 'two', mieteinnahmen: { kind: 'erfasst', value: 7000 } },
      { id: 'three', strasse: ' Waldweg ', hausnummer: '2', mieteinnahmen: { kind: 'erfasst', value: 6900 } },
    ] } } as unknown as TileFacts
    renderWithQuery(<Income facts={facts} />)
    expect(screen.getByText('Kaltmiete vor Kosten · Objekt 2')).toBeTruthy()
    expect(screen.getByText('Kaltmiete vor Kosten · Waldweg 2')).toBeTruthy()
  })
  it('returns no substitute when both amounts are missing', () => {
    renderWithQuery(<Income facts={{}} />)
    expect(screen.queryByText('Erfasste Kapitalerträge')).toBeNull()
  })
  it('does not claim two zero wages under a headline which is still open', () => {
    renderWithQuery(<NumericHero status={{ kind: 'spanne', from: 0, to: 200 }} byPerson={{ a: 0, b: 0 }} partnerName="B" />)
    expect(screen.queryByTestId('cockpit-einkommen-personen')).toBeNull()
  })
})
