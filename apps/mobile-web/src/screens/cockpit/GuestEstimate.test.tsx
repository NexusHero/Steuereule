import { canPreview } from '../shared/guestPreview'
import { expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { GuestEstimate } from './GuestEstimate'

const answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }

it('limits the local preview to the supported simple case', () => {
  expect(canPreview(2025, answers)).toBe(true)
  expect(canPreview(1900, answers)).toBe(false)
  expect(canPreview(2025, null)).toBe(false)
  for (const other of [{ job: 'Rente' }, { ausland: 'Ja, in die Schweiz' }, { kinder: 'Ja' }, { familienstand: 'Verheiratet' }]) {
    expect(canPreview(2025, { ...answers, ...other })).toBe(false)
  }
})

it('shows a live estimate only for consistent amounts and discards them on leaving', () => {
  const account = vi.fn()
  const show = () => renderWithQuery(<GuestEstimate year={2025} onAccount={account} onEdit={vi.fn()} />)
  const { unmount } = show()
  const enter = (id: string, value: string) => fireEvent.change(screen.getByTestId('guest-' + id), { target: { value } })
  enter('gross', '50.000')
  enter('tax', '8000')
  expect(screen.queryByTestId('guest-estimate')).toBeNull()
  enter('social', '10000')
  expect(screen.getByTestId('guest-estimate').textContent).toContain('€')
  expect(account).not.toHaveBeenCalled()
  enter('tax', '60000')
  expect(screen.queryByTestId('guest-estimate')).toBeNull()
  enter('tax', 'abc')
  expect(screen.queryByTestId('guest-estimate')).toBeNull()
  fireEvent.click(screen.getByTestId('cockpit-weiter'))
  expect(account).toHaveBeenCalledOnce()
  unmount()
  show()
  expect((screen.getByTestId('guest-gross') as HTMLInputElement).value).toBe('')
})
