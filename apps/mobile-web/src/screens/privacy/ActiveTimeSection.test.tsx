// ADR-0126 §6 — the measured time in Datenschutz: the minutes per tax year, switching the counting off and
// on, and deleting what was measured.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { ActiveTimeSection } from './ActiveTimeSection'

const URL_PATTERN = '*/v1/aktive-zeit'
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/[  ]/g, ' ')

describe('ActiveTimeSection (ADR-0126)', () => {
  it('shows the minutes per tax year, newest first, and switches the counting off', async () => {
    let tracking = true
    let body: unknown = null
    server.use(
      http.get(URL_PATTERN, () => HttpResponse.json({ tracking, informed: true, years: [{ year: 2025, minutes: 42 }, { year: 2026, minutes: 135 }] })),
      http.put(URL_PATTERN, async ({ request }) => {
        body = await request.json()
        tracking = false
        return HttpResponse.json({ tracking: false, informed: true, years: [] })
      }),
    )
    renderWithQuery(<ActiveTimeSection />)
    expect(await screen.findByText('Die Zeit wird gezählt.')).toBeTruthy()
    expect(text('aktive-zeit-2026')).toBe('2026: 2 Std. 15 Min.')
    expect(text('aktive-zeit-2025')).toBe('2025: 42 Min.')
    fireEvent.click(screen.getByTestId('aktive-zeit-umschalten'))
    await waitFor(() => expect(body).toEqual({ tracking: false }))
    expect(await screen.findByText('Die Zeit wird nicht gezählt.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Wieder zählen' })).toBeTruthy()
  })

  it('deletes the measured time', async () => {
    let years = [{ year: 2026, minutes: 30 }]
    let deleted = false
    server.use(
      http.get(URL_PATTERN, () => HttpResponse.json({ tracking: true, informed: true, years })),
      http.delete(URL_PATTERN, () => {
        deleted = true
        years = []
        return new HttpResponse(null, { status: 204 })
      }),
    )
    renderWithQuery(<ActiveTimeSection />)
    fireEvent.click(await screen.findByTestId('aktive-zeit-loeschen'))
    // It asks first; nothing is deleted before the confirmation.
    expect(deleted).toBe(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(screen.queryByTestId('aktive-zeit-2026')).toBeNull())
    expect(screen.queryByTestId('aktive-zeit-loeschen')).toBeNull()
  })

  it('offers no delete button while nothing was measured', async () => {
    renderWithQuery(<ActiveTimeSection />)
    expect(await screen.findByText('Die Zeit wird gezählt.')).toBeTruthy()
    expect(screen.queryByTestId('aktive-zeit-loeschen')).toBeNull()
  })

  it('says so when a change fails, and keeps showing the server’s state', async () => {
    server.use(http.put(URL_PATTERN, () => HttpResponse.json({ message: 'x' }, { status: 500 })))
    renderWithQuery(<ActiveTimeSection />)
    fireEvent.click(await screen.findByTestId('aktive-zeit-umschalten'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Die Zeit wird gezählt.')).toBeTruthy()
  })

  it('says that nothing is counted before the notice is answered, and offers to start', async () => {
    let body: unknown = null
    let informed = false
    server.use(
      http.get(URL_PATTERN, () => HttpResponse.json({ tracking: informed, informed, years: [] })),
      http.put(URL_PATTERN, async ({ request }) => {
        body = await request.json()
        informed = true
        return HttpResponse.json({ tracking: true, informed: true, years: [] })
      }),
    )
    renderWithQuery(<ActiveTimeSection />)
    expect(await screen.findByText('Die Zeit wird noch nicht gezählt: Du hast dich noch nicht entschieden.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verstanden, zählen' }))
    await waitFor(() => expect(body).toEqual({ tracking: true }))
    expect(await screen.findByText('Die Zeit wird gezählt.')).toBeTruthy()
  })

  it('offers a retry when the state cannot be loaded', async () => {
    server.use(http.get(URL_PATTERN, () => HttpResponse.json({ message: 'x' }, { status: 500 })))
    renderWithQuery(<ActiveTimeSection />)
    expect(await screen.findByTestId('aktive-zeit-ladefehler')).toBeTruthy()
    expect(screen.getByTestId('aktive-zeit-erneut')).toBeTruthy()
  })
})
