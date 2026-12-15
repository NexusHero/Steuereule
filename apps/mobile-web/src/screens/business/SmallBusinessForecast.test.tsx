import { expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { SmallBusinessForecast } from './SmallBusinessForecast'

it('separates the original forecast from identical actual turnover before 2025', () => {
  renderWithQuery(<SmallBusinessForecast year={2023} start="2021-01-01" check={{
    eligible: true, crossed: null, foundingYear: false, priorYearKnown: true, turnoverEur: 18000,
    priorYearLimitEur: 22000, currentYearLimitEur: 50000, matchesProfile: true, taxedFrom: null,
  }} />)
  const note = () => screen.getByTestId('ust-vergleich').textContent
  expect(note()).toContain('offen')
  fireEvent.change(screen.getByTestId('ust-prognose'), { target: { value: '50000' } })
  expect(note()).toContain('innerhalb')
  fireEvent.change(screen.getByTestId('ust-prognose'), { target: { value: '50001' } })
  expect(note()).toContain('überschreitet')
})
