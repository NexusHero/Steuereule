import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { MissingForPrintout } from './MissingForPrintout'

describe('the printout gap list', () => {
  it('accounts for both Swiss wages, children, partner details, commute and the unnamed remainder', () => {
    const fields = ['grenzgaenger', 'grenzgaengerPersonB', 'personB', 'kinder', 'arbeitswegUnvollstaendigB', 'zuLang.name', 'unknown']
    renderWithQuery(<MissingForPrintout fields={fields} count={fields.length} style={{}} testID="missing" />)
    const message = screen.getByTestId('missing').textContent
    for (const part of ['7 Angaben', 'A · Schweizer', 'B · Schweizer', 'Person B', 'Kind', '2 weitere']) expect(message).toContain(part)
    expect(message).not.toContain('unknown')
  })
  it('never exposes internal names for an entirely unknown list', () => {
    renderWithQuery(<MissingForPrintout fields={['unknown']} count={1} style={{}} testID="missing" />)
    expect(screen.getByTestId('missing').textContent).toBe('Für den Ausdruck fehlt noch 1 Angabe.')
  })
})
