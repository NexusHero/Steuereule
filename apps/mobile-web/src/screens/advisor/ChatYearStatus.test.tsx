import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { ChatYearStatus } from './ChatYearStatus'

describe('year status in chat', () => {
  it.each([
    ['bescheid', true, 'Einspruchsfrist bis 17.12.2026'],
    ['bescheid', false, 'Bescheid liegt vor'],
    ['eingereicht', false, 'Schon abgegeben'],
    ['offen', false, 'Im Verlauf prüfen'],
    ['error', false, 'Im Verlauf prüfen'],
  ] as const)('shows %s for the active year with running deadline %s', async (kind, running, message) => {
    const open = vi.fn()
    server.use(http.get('*/v1/verlauf', () => kind === 'error' ? HttpResponse.error() : HttpResponse.json({
      list: [{ year: 2024, kind: 'bescheid' }, { year: 2025, kind }],
      openItems: [2024, 2025].map(year => ({ year, kind: 'einspruchsfrist', deadline: { running: year === 2024 || running, endsOn: '2026-12-17' } })),
    })))
    renderWithQuery(<ChatYearStatus year={2025} open={open} />)
    const status = await screen.findByTestId('chat-year-status')
    expect(status.textContent).toContain(message)
    expect(status.textContent).toContain('2025')
    fireEvent.click(status)
    expect(open).toHaveBeenCalledOnce()
  })
})
