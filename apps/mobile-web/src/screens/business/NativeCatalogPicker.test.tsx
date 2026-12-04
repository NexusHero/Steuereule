import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'
import { NativeCatalogPicker } from './NativeCatalogPicker'

const options = [
  { key: 'a', label: 'Bäcker' },
  { key: 'b', label: 'Tischler' },
]

function renderPicker(value: string | null, onChange = vi.fn()) {
  renderInApp(<NativeCatalogPicker value={value} options={options} emptyLabel="Nichts gewählt" accessibilityLabel="Beruf" onChange={onChange} testID="beruf" />)
  return onChange
}

describe('the native catalogue picker', () => {
  it('shows the chosen label, or the empty one', () => {
    renderPicker('b')
    expect(screen.getByText('Tischler')).toBeTruthy()
  })

  it('shows the empty label when nothing is chosen', () => {
    renderPicker(null)
    expect(screen.getByText('Nichts gewählt')).toBeTruthy()
  })

  it('opens the list, reports the choice and closes', () => {
    const onChange = renderPicker(null)
    fireEvent.click(screen.getByTestId('beruf'))
    fireEvent.click(screen.getByTestId('beruf-a'))
    expect(onChange).toHaveBeenCalledWith('a')
    expect(screen.queryByTestId('beruf-liste')).toBeNull()
  })

  it('lets the user clear the choice', () => {
    const onChange = renderPicker('a')
    fireEvent.click(screen.getByTestId('beruf'))
    fireEvent.click(screen.getByTestId('beruf-leer'))
    expect(onChange).toHaveBeenCalledWith(null)
  })
})
